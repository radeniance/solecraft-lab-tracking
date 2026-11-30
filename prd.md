# Product Requirements Document (PRD) — SoleCraft Lab Tracking & Approval System

## 1. Project Overview & Business Context
- **Client:** SoleCraft Lab (`@solecraftlab.bdg`, Bandung — Owner: Bram)
- **Business Domain:** Shoe restoration, deep cleaning, and custom painting workshop handling 40–60 pairs of shoes per week (~160–240 pairs/month).
- **Core Problems Solved:**
  1. **Admin WhatsApp Overload:** Customers repeatedly message Admin asking for shoe status updates. Solved via a self-service public Tracking Page and 1-click WhatsApp (`wa.me`) notification shortcuts.
  2. **Custom Paint Revision Disputes:** Customers dispute colors or designs after final finishing because earlier WhatsApp chats get buried. Solved via a mandatory **Approval Gate** at the `SKETCH_BASECOAT` stage with immutable approval timestamps and a strict **maximum 2x revision** cap in the system.
  3. **Low Tech Literacy Among Workshop Technicians:** Technicians avoid complex desktop spreadsheets/apps. Solved via a **Mobile-First Technician Panel** requiring only 2–3 taps on a phone to update status and upload auto-compressed progress photos.
- **Delivery Timeline:**
  - **Day 4–5:** Early UI/flow preview for client visual feedback.
  - **Week 1–2:** Core MVP development and staging/testing release for workshop technicians at the end of Week 2.
  - **Week 3:** User Acceptance Testing (UAT), bugfixes, and minor UI adjustments strictly within agreed scope, followed by production Go-Live.

---

## 2. Brand Identity, Visual Theme & Assets
- **Design Direction:** Urban Streetwear / Dark Workshop aesthetic, high contrast for readability under bright workshop lighting.
- **Color Palette:**
  - **Background / Dominant:** Dark Charcoal (`#121212`)
  - **Elevated Surface / Cards:** Dark Graphite (`#1C1C1C` / `#242424`) with subtle borders (`#2E2E2E`)
  - **Primary Text / Neutral:** Off-White (`#F5F5F5`), Muted Secondary Text (`#A3A3A3`)
  - **Primary Accent / CTA:** Safety Orange (`#FF5500`) — strictly reserved for primary action buttons, active stage indicators, and high-priority badges.
  - **Semantic Status Colors:** Success/Ready (`#22C55E`), Warning/Waiting Approval (`#F59E0B`), Danger/Revision Requested (`#EF4444`).
- **Brand Logo Asset:** `logo-solecraft.jpg` in workspace root (~1.19 MB raw JPEG). During frontend setup, crop padding and convert to optimized `.webp`/`.png` (<30 KB) plus favicon/mobile icon assets for fast Largest Contentful Paint (LCP).
- **Official Admin WhatsApp Contact:** `6281234567890` (`0812-3456-7890`) — used when customers hit the 2x revision limit and need direct Admin consultation.

---

## 3. Architecture & Technical Stack
- **Architectural Pattern:** Strictly decoupled Single-Page Application (SPA) Frontend communicating with a stateless REST JSON API Backend over HTTPS. No monolithic/SSR hybrid frameworks.
- **Codebase Language Rule:** Strictly **English** for all code identifiers, variables, types, functions, database tables/columns, enum constants, and API routes. Bahasa Indonesia is used **only** for user-facing UI text/templates and optional inline comments.
- **Frontend:**
  - **Framework:** Vite + React (TypeScript)
  - **Styling:** Tailwind CSS
  - **Hosting:** Cloudflare Pages (Free tier with global CDN & SSL)
- **Backend:**
  - **Language & Router:** Golang with **Gin (`gin-gonic/gin`)**
  - **Database Driver:** **`jackc/pgx/v5`** (parameterized SQL / clean repository pattern, no heavy ORM)
  - **Object Storage SDK:** `aws-sdk-go-v2` (S3-compatible client)
  - **Authentication:** `bcrypt` password hashing + signed JWT (via HttpOnly cookie or Bearer token) with role-based middleware
  - **Hosting:** PaaS (e.g., Railway or Fly.io)
- **Database:**
  - **Neon Serverless PostgreSQL** (connected directly from Golang backend via pooled `DATABASE_URL`; all auth and business rules live exclusively in the Golang backend).
- **File / Photo Storage:**
  - **Cloudflare R2** (S3-compatible object storage; zero image binaries stored in PostgreSQL).

---

## 4. User Roles & Permissions (RBAC)

### 4.1 Customer (Public Access + Lightweight Verification)
- **No account registration/login.**
- Enters `order_code` (case-insensitive, e.g., `sc-084` normalized to `SC-084`) + **last 4 digits of Customer WhatsApp number**.
- Protected by backend **rate limiting** (max 5 failed verification attempts per IP / `order_code` per 15-minute window) to prevent brute-force guessing of the 4-digit verification code.
- Upon verification, receives a short-lived verification token/session scoped to that `order_code` allowing:
  - Viewing order summary (e.g., `2/3 Sepatu Siap Ambil`) and individual shoe cards, stage timelines, and progress photos.
  - Submitting **Approve** (`Setuju, Lanjut Finishing`) or **Request Revision** (`Minta Revisi` + notes) on items currently in `SKETCH_BASECOAT` with `approval_status = WAITING_APPROVAL`.

### 4.2 Technician (`TECHNICIAN` Role)
- Logs into a dedicated **Mobile-First Workshop Panel** (persistent/long-lived session to minimize re-login friction, minimum `48px` tap targets).
- **Allowed Actions:**
  - View active shoe queue (filterable by stage or searchable by `order_code` / shoe name).
  - View shoe specifications (`shoe_brand_model`, `shoe_size`, `initial_color`, selected `services`, `special_notes`) and any customer `revision_notes`.
  - Advance shoe status strictly following backend state machine rules and upload progress photos (2–3 taps max).
- **Restricted Actions (`403 Forbidden` enforced in Golang middleware):**
  - Cannot create, edit, or delete orders/items.
  - Cannot bypass customer approval locks.
  - Cannot mark items as `PICKED_UP` or manage staff accounts.

### 4.3 Admin (`ADMIN` Role)
- Full access to the Admin Dashboard (responsive for desktop & mobile).
- **Allowed Actions:**
  - Create new orders (auto-generated sequential `order_code`) with `1..N` shoe items in a single order.
  - Edit order/item details or cancel erroneous entries.
  - Monitor all workshop items, progress photos, customer approval audit logs, and which technician updated each stage.
  - View dedicated operational filter queues:
    - **Needs WA Notification** (newly created orders, items newly moved to `SKETCH_BASECOAT` waiting approval, items newly moved to `READY_FOR_PICKUP`).
    - **Revision Requested** (items flagged `REVISION_REQUESTED` by customers).
  - Trigger 1-click **WhatsApp Shortcut (`wa.me`)** buttons with pre-filled contextual Indonesian templates + direct tracking URL, and record notification status (`last_notified_stage` / timestamp) so Admin knows who has already been contacted.
  - Mark individual shoe items as `PICKED_UP` ("Sudah Diambil") or use a bulk **"Tandai Semua Diambil"** action on the order level.
  - Manage staff accounts (`ADMIN` and `TECHNICIAN` credentials).

---

## 5. Core Domain Rules & State Machines

### 5.1 Order & Multi-Shoe Relationship (`1:N`)
- **Order (`orders`):**
  - `order_code`: Auto-generated sequential code formatted `SC-XXX` (zero-padded to 3 digits up to `SC-999`, expanding naturally to `SC-1000+`), backed by a PostgreSQL `SEQUENCE` (initial seed value configurable so SoleCraft Lab can continue from their current physical receipt number).
  - Stores `customer_name`, `customer_phone` (normalized to `628...` format, storing last 4 digits or matching against normalized phone), `created_at`, `updated_at`.
  - Overall order progress is **derived** from its child `order_items` (e.g., `X of Y items Ready for Pickup / Picked Up`).
- **Order Item / Shoe (`order_items`):**
  - Belongs to one `Order` (`order_id`).
  - Fields per shoe:
    - `shoe_brand_model` (string, required — e.g., `"Nike Air Force 1 Low"`)
    - `shoe_size` (string, required — e.g., `"42"`)
    - `initial_color` (string, required — e.g., `"Triple White"`)
    - `services` (multi-select array/relation of at least 1 service)
    - `special_notes` (text, optional — e.g., `"Swoosh dicat biru navy matte, midsole jangan kena cat"`)
    - `workflow_type` (`REGULAR` | `CUSTOM`)
    - `requires_approval` (boolean)
    - `current_stage` (enum)
    - `approval_status` (`NOT_REQUIRED` | `PENDING_STAGE` | `WAITING_APPROVAL` | `APPROVED` | `REVISION_REQUESTED`)
    - `revision_count` (integer, default `0`, max `2`)

### 5.2 Service Catalog & Automatic Workflow Routing
Admin can select **one or multiple services** per pair of shoes:

| Service Code | UI Label (Indonesian) | Category |
| :--- | :--- | :--- |
| `DEEP_CLEAN` | Deep Clean | Regular |
| `UNYELLOWING` | Unyellowing Midsole | Regular |
| `REGLUE_STITCH` | Reglue / Jahit Sol | Regular |
| `REPAINT` | Repaint | Custom |
| `CUSTOM_PAINTING` | Custom Painting | Custom |

- **Routing Rule:** If **at least one** selected service is in the `Custom` category (`REPAINT` or `CUSTOM_PAINTING`), the shoe automatically uses `workflow_type = CUSTOM` and `requires_approval = true`. Otherwise, it uses `workflow_type = REGULAR` and `requires_approval = false`.

### 5.3 Finite State Machines (Strictly Validated in Backend)

#### Track A — `REGULAR` Workflow (`requires_approval = false`)
1. `RECEIVED` — UI: *"Diterima"* (Initial state when Admin creates order)
2. `DEEP_CLEAN` — UI: *"Deep Clean"* (Updated by Technician/Admin)
3. `DRYING_QC` — UI: *"Pengeringan & QC"* (Updated by Technician/Admin)
4. `READY_FOR_PICKUP` — UI: *"Siap Ambil"* (Updated by Technician/Admin)
5. `PICKED_UP` — UI: *"Sudah Diambil"* (Updated by Admin only upon customer handover)

#### Track B — `CUSTOM` Workflow (`requires_approval = true`)
1. `RECEIVED` — UI: *"Diterima"*
2. `DEEP_CLEAN` — UI: *"Deep Clean"*
3. `SKETCH_BASECOAT` — UI: *"Sketsa / Cat Dasar"* (**APPROVAL GATE**)
   - Requiring at least 1 progress photo upload when entering or re-submitting `SKETCH_BASECOAT`.
   - Upon Technician photo upload at `SKETCH_BASECOAT`, `approval_status` becomes `WAITING_APPROVAL`.
   - **Hard State Lock:** Transition from `SKETCH_BASECOAT` to `FINISHING` is **rejected (`400/409`)** by the Golang backend unless `approval_status == APPROVED`.
   - **Customer Decision Path 1 — Approve (`"Setuju, Lanjut Finishing"`):**
     - Atomic/idempotent update: only succeeds if `current_stage == SKETCH_BASECOAT` and `approval_status == WAITING_APPROVAL`.
     - Sets `approval_status = APPROVED`, records `approved_at` timestamp, client IP, and user-agent in the approval audit log.
     - Permanently locks approval UI on that item and unlocks Technician transition to `FINISHING`.
   - **Customer Decision Path 2 — Request Revision (`"Minta Revisi"` + mandatory `revision_note`):**
     - Backend enforces `revision_count < 2`. If `revision_count >= 2`, backend rejects request with `403/422`.
     - Increments `revision_count` (`+1`), sets `approval_status = REVISION_REQUESTED`, logs `revision_note` with timestamp, and surfaces urgent badge in Technician & Admin panels.
     - Technician reworks the shoe and uploads a new `SKETCH_BASECOAT` photo -> `approval_status` resets to `WAITING_APPROVAL` for customer re-evaluation.
   - **2x Revision Cap UX (`revision_count >= 2`):**
     - When `revision_count == 2` and `approval_status == WAITING_APPROVAL`:
       - `"Setuju, Lanjut Finishing"` button **remains active**.
       - `"Minta Revisi"` button is **disabled/replaced** with UI notice: *"Batas revisi di sistem (maks. 2x) sudah tercapai. Hubungi Admin untuk revisi lanjutan"* + direct CTA button opening `https://wa.me/6281234567890` with pre-filled `order_code` & shoe name.
4. `FINISHING` — UI: *"Finishing"* (Unlocked only after `approval_status == APPROVED`)
5. `READY_FOR_PICKUP` — UI: *"Siap Ambil"*
6. `PICKED_UP` — UI: *"Sudah Diambil"* (Updated by Admin only)

---

## 6. Photo Upload & Compression Specification
1. **Client-Side Compression (React Frontend):**
   - Triggered automatically in the browser before upload when Technician selects/captures a photo from phone camera.
   - Resizes longest edge to max `1280px` (maintaining aspect ratio) and encodes to `image/webp` (fallback `image/jpeg`) at `0.75–0.80` quality.
   - Target output size: **~150–250 KB** (down from 5–10 MB raw camera photos) while preserving accurate paint shade visibility.
2. **Backend Validation & Cloudflare R2 Upload (Golang):**
   - Multipart upload endpoint validates authenticated staff role, checks MIME header (`image/webp`, `image/jpeg`, `image/png`), and enforces hard max upload size (`1 MB` safety ceiling).
   - Uploads to Cloudflare R2 under deterministic prefix: `orders/{order_code}/{item_id}/{stage}-{timestamp}-{short_id}.webp`.
   - Saves resulting public URL, stage, uploader `user_id`, and `created_at` in `item_photos` / `stage_logs`.

---

## 7. WhatsApp Shortcut (`wa.me`) Templates
No paid third-party WhatsApp API. Admin Panel provides 1-click buttons generating `https://wa.me/{customer_phone_62}?text={encoded_message}`:
1. **Order Created Template:** Shares `order_code`, list of shoes, direct tracking link, and reminder to verify using last 4 digits of their WA number.
2. **Approval Needed (`SKETCH_BASECOAT`) Template:** Notifies customer that basecoat/sketch photo is uploaded and requests clicking `"Setuju, Lanjut Finishing"` or `"Minta Revisi"` via tracking link so finishing can proceed.
3. **Ready for Pickup (`READY_FOR_PICKUP`) Template:** Notifies customer which shoe(s) under `order_code` are ready for pickup at SoleCraft Lab Bandung.

Clicking a WA shortcut also lets Admin mark/update `last_wa_notified_at` so the Admin queue stays clean and avoids duplicate manual chats.

---

## 8. Out-of-Scope (Strict Guardrails)
The following features are **explicitly excluded** from this MVP release:
- Point of Sale (POS), cashier checkout, pricing calculations, invoicing, or online payment gateways.
- Financial reporting, accounting ledgers, or revenue analytics dashboards.
- Paint, material, or workshop inventory management.
- Automated paid WhatsApp Blast APIs, webhooks, or chatbot integrations.
- PDF receipt generation or thermal printer integration.
- Native mobile applications (iOS/Android App Store builds).

---

## 9. Non-Functional Requirements & Acceptance Criteria
- **Technician Usability:** Updating a shoe's stage + uploading a photo from a smartphone takes **no more than 3 taps** once on the queue screen.
- **Security:**
  - Customer 4-digit WA verification endpoint is rate-limited against brute-force enumeration.
  - Approval endpoint is idempotent and enforces strict state locks.
  - Technician vs Admin RBAC enforced via backend JWT middleware.
  - All SQL queries use parameterized statements via `pgx/v5`.
  - Strict CORS allowlist configured between Cloudflare Pages origin and Golang API origin.
- **Performance & Cost:**
  - Compressed image uploads complete in <3 seconds on standard mobile 4G.
  - Optimized static assets keep initial page load fast and monthly cloud storage comfortably within Cloudflare R2's 10 GB free tier.

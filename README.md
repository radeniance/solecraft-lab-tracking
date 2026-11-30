# SoleCraft Lab — Shoe Tracking & Custom Paint Approval System

Decoupled Single-Page Application (React + TypeScript + Tailwind CSS v4) and Stateless REST API (Golang + Gin + `pgx/v5` + `aws-sdk-go-v2` Cloudflare R2) built for **SoleCraft Lab (`@solecraftlab.bdg`)**.

## Architecture Overview

- **`backend/`**: Golang REST API (`Gin`, `jackc/pgx/v5`, `golang-jwt/jwt/v5`, `bcrypt`, `aws-sdk-go-v2` S3/R2).
  - Enforces strict `REGULAR` vs `CUSTOM` finite state machines, mandatory `SKETCH_BASECOAT` photo & customer approval lock before `FINISHING`, strict `2x` revision cap, sliding-window rate limiting on 4-digit WhatsApp verification, and `ADMIN` vs `TECHNICIAN` RBAC.
- **`frontend/`**: Vite + React 19 + TypeScript + Tailwind CSS v4 (`@tailwindcss/vite`).
  - Public Customer Tracking & Approval Gate (`/`, `/track/:orderCode`)
  - Mobile-First Workshop Technician Panel (`/workshop`) with client-side `<=1280px` WebP photo compression (`2-3` taps max)
  - Operational Admin Dashboard (`/admin`) with multi-shoe (`1..N`) order builder, `Needs WA` & `Revision Requested` queues, and 1-click `wa.me` shortcuts.

---

## Quick Start (Local Development)

### 1. Start PostgreSQL (Docker) or Configure Neon `DATABASE_URL`

```powershell
docker compose up -d
```

*(Or edit `backend/.env` and set `DATABASE_URL` to your Neon Serverless PostgreSQL connection string.)*

### 2. Seed Initial Staff Accounts & Sample Order

```powershell
cd backend
go run ./cmd/seed
```

Default seeded accounts (change passwords in production via Admin -> Staff & No. Nota):
- **Admin:** `admin` / `solecraft123`
- **Teknisi Custom:** `tech1` / `bengkel123`
- **Teknisi Clean:** `tech2` / `bengkel123`
- **Sample Order:** `SC-084` (Customer 4-digit WA verification PIN: `5432`)

### 3. Run Golang Backend API (`:8080`)

```powershell
cd backend
go run ./cmd/api
```

### 4. Run React Frontend (`:5173`)

```powershell
cd frontend
npm run dev
```

---

## Switching to Production (Neon PostgreSQL + Cloudflare R2 + Cloudflare Pages)

1. **Backend (`Railway` / `Fly.io`):**
   - Set `APP_ENV=production`
   - Set `DATABASE_URL` to your pooled Neon PostgreSQL URL (`DB_QUERY_EXEC_MODE=cache_describe` is enabled by default for PgBouncer compatibility).
   - Set `STORAGE_DRIVER=r2` along with `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `R2_PUBLIC_BASE_URL`.
   - Set `CORS_ALLOWED_ORIGINS=https://your-domain.pages.dev` and a strong 32+ char `JWT_SECRET`.
2. **Frontend (`Cloudflare Pages`):**
   - Root directory: `frontend`
   - Build command: `npm run build`
   - Output directory: `dist` (includes `_redirects` for SPA client routing)
   - Environment variables: `VITE_API_BASE_URL`, `VITE_PUBLIC_APP_URL`, `VITE_ADMIN_WHATSAPP`.

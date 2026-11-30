-- SoleCraft Lab Tracking & Approval System
-- Initial PostgreSQL schema (compatible with PostgreSQL 16+ & Neon Serverless Postgres)

CREATE SEQUENCE IF NOT EXISTS order_code_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('ADMIN', 'TECHNICIAN')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_code TEXT NOT NULL UNIQUE,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    customer_phone_last4 CHAR(4) NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CANCELLED')),
    cancel_reason TEXT,
    cancelled_at TIMESTAMPTZ,
    pending_order_wa BOOLEAN NOT NULL DEFAULT TRUE,
    last_wa_notified_at TIMESTAMPTZ,
    created_by BIGINT REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    item_index SMALLINT NOT NULL CHECK (item_index > 0),
    shoe_brand_model TEXT NOT NULL,
    shoe_size TEXT NOT NULL,
    initial_color TEXT NOT NULL,
    services TEXT[] NOT NULL CHECK (cardinality(services) >= 1),
    special_notes TEXT NOT NULL DEFAULT '',
    workflow_type TEXT NOT NULL CHECK (workflow_type IN ('REGULAR', 'CUSTOM')),
    requires_approval BOOLEAN NOT NULL DEFAULT FALSE,
    current_stage TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (
        current_stage IN (
            'RECEIVED',
            'DEEP_CLEAN',
            'DRYING_QC',
            'SKETCH_BASECOAT',
            'FINISHING',
            'READY_FOR_PICKUP',
            'PICKED_UP'
        )
    ),
    approval_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED' CHECK (
        approval_status IN (
            'NOT_REQUIRED',
            'PENDING_STAGE',
            'WAITING_APPROVAL',
            'APPROVED',
            'REVISION_REQUESTED'
        )
    ),
    revision_count SMALLINT NOT NULL DEFAULT 0 CHECK (revision_count >= 0 AND revision_count <= 2),
    latest_revision_note TEXT,
    approved_at TIMESTAMPTZ,
    pending_wa_event TEXT CHECK (
        pending_wa_event IS NULL OR pending_wa_event IN ('APPROVAL_NEEDED', 'READY_FOR_PICKUP')
    ),
    last_wa_notified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (order_id, item_index)
);

CREATE TABLE IF NOT EXISTS item_photos (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_item_id BIGINT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
    stage TEXT NOT NULL CHECK (
        stage IN (
            'RECEIVED',
            'DEEP_CLEAN',
            'DRYING_QC',
            'SKETCH_BASECOAT',
            'FINISHING',
            'READY_FOR_PICKUP',
            'PICKED_UP'
        )
    ),
    storage_key TEXT NOT NULL,
    public_url TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
    uploaded_by BIGINT REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stage_logs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_item_id BIGINT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
    from_stage TEXT,
    to_stage TEXT NOT NULL,
    actor_user_id BIGINT REFERENCES users(id),
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS approval_logs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_item_id BIGINT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
    action TEXT NOT NULL CHECK (action IN ('APPROVED', 'REVISION_REQUESTED')),
    revision_number SMALLINT NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    client_ip TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Foreign key indexes (PostgreSQL does not auto-index FK columns)
CREATE INDEX IF NOT EXISTS idx_orders_created_by ON orders (created_by);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_item_photos_order_item_id ON item_photos (order_item_id);
CREATE INDEX IF NOT EXISTS idx_item_photos_uploaded_by ON item_photos (uploaded_by);
CREATE INDEX IF NOT EXISTS idx_stage_logs_order_item_id ON stage_logs (order_item_id);
CREATE INDEX IF NOT EXISTS idx_stage_logs_actor_user_id ON stage_logs (actor_user_id);
CREATE INDEX IF NOT EXISTS idx_approval_logs_order_item_id ON approval_logs (order_item_id);

-- Operational partial indexes for high-frequency queues
CREATE INDEX IF NOT EXISTS idx_orders_active_created_at
    ON orders (created_at DESC)
    WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_orders_pending_wa
    ON orders (created_at DESC)
    WHERE status = 'ACTIVE' AND pending_order_wa = TRUE;

CREATE INDEX IF NOT EXISTS idx_order_items_active_stage
    ON order_items (current_stage, updated_at DESC)
    WHERE current_stage <> 'PICKED_UP';

CREATE INDEX IF NOT EXISTS idx_order_items_pending_wa_event
    ON order_items (pending_wa_event, updated_at DESC)
    WHERE pending_wa_event IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_order_items_revision_requested
    ON order_items (updated_at DESC)
    WHERE approval_status = 'REVISION_REQUESTED';

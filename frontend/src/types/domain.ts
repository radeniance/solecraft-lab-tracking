export type Role = 'ADMIN' | 'TECHNICIAN';

export type ServiceCode =
  | 'DEEP_CLEAN'
  | 'UNYELLOWING'
  | 'REGLUE_STITCH'
  | 'REPAINT'
  | 'CUSTOM_PAINTING';

export type WorkflowType = 'REGULAR' | 'CUSTOM';

export type Stage =
  | 'RECEIVED'
  | 'DEEP_CLEAN'
  | 'DRYING_QC'
  | 'SKETCH_BASECOAT'
  | 'FINISHING'
  | 'READY_FOR_PICKUP'
  | 'PICKED_UP';

export type ApprovalStatus =
  | 'NOT_REQUIRED'
  | 'PENDING_STAGE'
  | 'WAITING_APPROVAL'
  | 'APPROVED'
  | 'REVISION_REQUESTED';

export type OrderStatus = 'ACTIVE' | 'CANCELLED';

export type WAEvent = 'APPROVAL_NEEDED' | 'READY_FOR_PICKUP';

export interface StaffUser {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ItemPhoto {
  id: number;
  order_item_id: number;
  stage: Stage;
  storage_key?: string;
  public_url: string;
  mime_type: string;
  size_bytes: number;
  uploaded_by?: number;
  uploader_name?: string;
  created_at: string;
}

export interface StageLog {
  id: number;
  order_item_id: number;
  from_stage?: Stage | null;
  to_stage: Stage;
  actor_user_id?: number;
  actor_name?: string;
  note: string;
  created_at: string;
}

export interface ApprovalLog {
  id: number;
  order_item_id?: number;
  action: 'APPROVED' | 'REVISION_REQUESTED';
  revision_number: number;
  note: string;
  client_ip?: string;
  user_agent?: string;
  created_at: string;
}

export interface OrderItem {
  id: number;
  order_id: number;
  order_code?: string;
  customer_name?: string;
  customer_phone?: string;
  order_status?: OrderStatus;
  item_index: number;
  shoe_brand_model: string;
  shoe_size: string;
  initial_color: string;
  services: ServiceCode[];
  special_notes: string;
  workflow_type: WorkflowType;
  requires_approval: boolean;
  current_stage: Stage;
  approval_status: ApprovalStatus;
  revision_count: number;
  max_revisions?: number;
  latest_revision_note?: string | null;
  approved_at?: string | null;
  pending_wa_event?: WAEvent | null;
  last_wa_notified_at?: string | null;
  created_at?: string;
  updated_at: string;
  photos?: ItemPhoto[];
  stage_logs?: StageLog[];
  approval_logs?: ApprovalLog[];
}

export interface Order {
  id: number;
  order_code: string;
  customer_name: string;
  customer_phone: string;
  customer_phone_last4: string;
  status: OrderStatus;
  cancel_reason?: string | null;
  cancelled_at?: string | null;
  pending_order_wa: boolean;
  last_wa_notified_at?: string | null;
  created_at: string;
  updated_at: string;
  items: OrderItem[];
}

export interface AdminQueueCounts {
  needs_wa: number;
  revision_requested: number;
  active_workshop: number;
  ready_for_pickup: number;
  completed: number;
}

export interface PublicOrderSummary {
  total_items: number;
  ready_for_pickup: number;
  picked_up: number;
  waiting_approval: number;
  revision_requested: number;
}

export interface PublicOrder {
  order_code: string;
  customer_name: string;
  status: OrderStatus;
  cancel_reason?: string | null;
  created_at: string;
  updated_at: string;
  summary: PublicOrderSummary;
  items: OrderItem[];
}

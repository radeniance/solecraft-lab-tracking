package domain

import (
	"errors"
	"time"
)

type Role string

const (
	RoleAdmin      Role = "ADMIN"
	RoleTechnician Role = "TECHNICIAN"
)

type ServiceCode string

const (
	ServiceDeepClean      ServiceCode = "DEEP_CLEAN"
	ServiceUnyellowing    ServiceCode = "UNYELLOWING"
	ServiceReglueStitch   ServiceCode = "REGLUE_STITCH"
	ServiceRepaint        ServiceCode = "REPAINT"
	ServiceCustomPainting ServiceCode = "CUSTOM_PAINTING"
)

type WorkflowType string

const (
	WorkflowRegular WorkflowType = "REGULAR"
	WorkflowCustom  WorkflowType = "CUSTOM"
)

type Stage string

const (
	StageReceived       Stage = "RECEIVED"
	StageDeepClean      Stage = "DEEP_CLEAN"
	StageDryingQC       Stage = "DRYING_QC"
	StageSketchBasecoat Stage = "SKETCH_BASECOAT"
	StageFinishing      Stage = "FINISHING"
	StageReadyForPickup Stage = "READY_FOR_PICKUP"
	StagePickedUp       Stage = "PICKED_UP"
)

type ApprovalStatus string

const (
	ApprovalNotRequired       ApprovalStatus = "NOT_REQUIRED"
	ApprovalPendingStage      ApprovalStatus = "PENDING_STAGE"
	ApprovalWaitingApproval   ApprovalStatus = "WAITING_APPROVAL"
	ApprovalApproved          ApprovalStatus = "APPROVED"
	ApprovalRevisionRequested ApprovalStatus = "REVISION_REQUESTED"
)

type OrderStatus string

const (
	OrderStatusActive    OrderStatus = "ACTIVE"
	OrderStatusCancelled OrderStatus = "CANCELLED"
)

type WAEvent string

const (
	WAEventApprovalNeeded WAEvent = "APPROVAL_NEEDED"
	WAEventReadyForPickup WAEvent = "READY_FOR_PICKUP"
)

const MaxRevisions = 2

var (
	ErrNotFound             = errors.New("resource not found")
	ErrUnauthorized         = errors.New("unauthorized")
	ErrForbiddenRole        = errors.New("forbidden for current role")
	ErrInvalidInput         = errors.New("invalid input")
	ErrInvalidService       = errors.New("invalid or empty service selection")
	ErrInvalidPhone         = errors.New("invalid indonesian whatsapp phone number")
	ErrInvalidTransition    = errors.New("invalid stage transition")
	ErrApprovalRequired     = errors.New("customer approval is required before finishing")
	ErrPhotoRequired        = errors.New("progress photo is required for sketch basecoat")
	ErrInvalidApprovalState = errors.New("item is not awaiting customer approval")
	ErrRevisionLimitReached       = errors.New("maximum revision limit reached")
	ErrRevisionNoteRequired       = errors.New("revision note is required")
	ErrOrderCancelled             = errors.New("order has been cancelled")
	ErrPhotoImmutable             = errors.New("approved sketch photo is immutable")
	ErrCannotDeleteLastSketch     = errors.New("cannot delete the sole sketch photo while awaiting approval")
	ErrRevertReasonRequired       = errors.New("revert reason is required")
	ErrConflict                   = errors.New("conflict")
)

type User struct {
	ID           int64     `json:"id"`
	Username     string    `json:"username"`
	FullName     string    `json:"full_name"`
	PasswordHash string    `json:"-"`
	Role         Role      `json:"role"`
	IsActive     bool      `json:"is_active"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type Order struct {
	ID                int64       `json:"id"`
	OrderCode         string      `json:"order_code"`
	CustomerName      string      `json:"customer_name"`
	CustomerPhone     string      `json:"customer_phone"`
	CustomerPhoneLast string      `json:"customer_phone_last4"`
	Status            OrderStatus `json:"status"`
	CancelReason      *string     `json:"cancel_reason,omitempty"`
	CancelledAt       *time.Time  `json:"cancelled_at,omitempty"`
	PendingOrderWA    bool        `json:"pending_order_wa"`
	LastWANotifiedAt  *time.Time  `json:"last_wa_notified_at,omitempty"`
	CreatedBy         *int64      `json:"created_by,omitempty"`
	CreatedAt         time.Time   `json:"created_at"`
	UpdatedAt         time.Time   `json:"updated_at"`
	Items             []OrderItem `json:"items,omitempty"`
}

type OrderItem struct {
	ID                 int64          `json:"id"`
	OrderID            int64          `json:"order_id"`
	OrderCode          string         `json:"order_code,omitempty"`
	CustomerName       string         `json:"customer_name,omitempty"`
	CustomerPhone      string         `json:"customer_phone,omitempty"`
	OrderStatus        OrderStatus    `json:"order_status,omitempty"`
	ItemIndex          int            `json:"item_index"`
	ShoeBrandModel     string         `json:"shoe_brand_model"`
	ShoeSize           string         `json:"shoe_size"`
	InitialColor       string         `json:"initial_color"`
	Services           []string       `json:"services"`
	SpecialNotes       string         `json:"special_notes"`
	WorkflowType       WorkflowType   `json:"workflow_type"`
	RequiresApproval   bool           `json:"requires_approval"`
	CurrentStage       Stage          `json:"current_stage"`
	ApprovalStatus     ApprovalStatus `json:"approval_status"`
	RevisionCount      int            `json:"revision_count"`
	LatestRevisionNote *string        `json:"latest_revision_note,omitempty"`
	ApprovedAt         *time.Time     `json:"approved_at,omitempty"`
	PendingWAEvent     *string        `json:"pending_wa_event,omitempty"`
	LastWANotifiedAt   *time.Time     `json:"last_wa_notified_at,omitempty"`
	CreatedAt          time.Time      `json:"created_at"`
	UpdatedAt          time.Time      `json:"updated_at"`
	Photos             []ItemPhoto    `json:"photos,omitempty"`
	StageLogs          []StageLog     `json:"stage_logs,omitempty"`
	ApprovalLogs       []ApprovalLog  `json:"approval_logs,omitempty"`
}

type ItemPhoto struct {
	ID            int64     `json:"id"`
	OrderItemID   int64     `json:"order_item_id"`
	Stage         Stage     `json:"stage"`
	StorageKey    string    `json:"storage_key"`
	PublicURL     string    `json:"public_url"`
	MimeType      string    `json:"mime_type"`
	SizeBytes     int       `json:"size_bytes"`
	UploadedBy    *int64    `json:"uploaded_by,omitempty"`
	UploaderName  string    `json:"uploader_name,omitempty"`
	CreatedAt     time.Time `json:"created_at"`
}

type StageLog struct {
	ID          int64     `json:"id"`
	OrderItemID int64     `json:"order_item_id"`
	FromStage   *string   `json:"from_stage,omitempty"`
	ToStage     Stage     `json:"to_stage"`
	ActorUserID *int64    `json:"actor_user_id,omitempty"`
	ActorName   string    `json:"actor_name,omitempty"`
	Note        string    `json:"note"`
	CreatedAt   time.Time `json:"created_at"`
}

type ApprovalLog struct {
	ID             int64     `json:"id"`
	OrderItemID    int64     `json:"order_item_id"`
	Action         string    `json:"action"`
	RevisionNumber int       `json:"revision_number"`
	Note           string    `json:"note"`
	ClientIP       string    `json:"client_ip,omitempty"`
	UserAgent      string    `json:"user_agent,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
}

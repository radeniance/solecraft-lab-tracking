package repository

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"solecraft-backend/internal/domain"
	"solecraft-backend/internal/storage"
)

type OrderRepository struct {
	pool *pgxpool.Pool
}

func NewOrderRepository(pool *pgxpool.Pool) *OrderRepository {
	return &OrderRepository{pool: pool}
}

type CreateOrderItemInput struct {
	ShoeBrandModel   string
	ShoeSize         string
	InitialColor     string
	Services         []string
	SpecialNotes     string
	WorkflowType     domain.WorkflowType
	RequiresApproval bool
	ApprovalStatus   domain.ApprovalStatus
}

type OrderListFilter struct {
	Queue  string // ALL | NEEDS_WA | REVISION_REQUESTED | ACTIVE | READY | COMPLETED | CANCELLED
	Search string
	Limit  int
	Offset int
}

type AdminQueueCounts struct {
	NeedsWA           int `json:"needs_wa"`
	RevisionRequested int `json:"revision_requested"`
	ActiveWorkshop    int `json:"active_workshop"`
	ReadyForPickup    int `json:"ready_for_pickup"`
	Completed         int `json:"completed"`
}

type StaffItemFilter struct {
	Stage          string
	ApprovalStatus string
	Search         string
	IncludePicked  bool
}

func (r *OrderRepository) CreateOrderWithItems(
	ctx context.Context,
	customerName string,
	normalizedPhone string,
	phoneLast4 string,
	createdBy int64,
	items []CreateOrderItemInput,
) (*domain.Order, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, fmt.Errorf("begin create order tx: %w", err)
	}
	defer tx.Rollback(ctx)

	var seq int64
	if err := tx.QueryRow(ctx, `SELECT nextval('order_code_seq')`).Scan(&seq); err != nil {
		return nil, fmt.Errorf("nextval order_code_seq: %w", err)
	}
	orderCode := domain.FormatOrderCode(seq)

	var order domain.Order
	const insertOrderQ = `
		INSERT INTO orders (order_code, customer_name, customer_phone, customer_phone_last4, created_by)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING id, order_code, customer_name, customer_phone, customer_phone_last4, status,
		          cancel_reason, cancelled_at, pending_order_wa, last_wa_notified_at, created_by, created_at, updated_at
	`
	if err := tx.QueryRow(ctx, insertOrderQ, orderCode, customerName, normalizedPhone, phoneLast4, createdBy).Scan(
		&order.ID, &order.OrderCode, &order.CustomerName, &order.CustomerPhone, &order.CustomerPhoneLast,
		&order.Status, &order.CancelReason, &order.CancelledAt, &order.PendingOrderWA, &order.LastWANotifiedAt,
		&order.CreatedBy, &order.CreatedAt, &order.UpdatedAt,
	); err != nil {
		return nil, fmt.Errorf("insert order: %w", err)
	}

	const insertItemQ = `
		INSERT INTO order_items (
			order_id, item_index, shoe_brand_model, shoe_size, initial_color,
			services, special_notes, workflow_type, requires_approval, current_stage, approval_status
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'RECEIVED', $10)
		RETURNING id, order_id, item_index, shoe_brand_model, shoe_size, initial_color,
		          services, special_notes, workflow_type, requires_approval, current_stage,
		          approval_status, revision_count, latest_revision_note, approved_at,
		          pending_wa_event, last_wa_notified_at, created_at, updated_at
	`
	const insertStageLogQ = `
		INSERT INTO stage_logs (order_item_id, from_stage, to_stage, actor_user_id, note)
		VALUES ($1, NULL, 'RECEIVED', $2, 'Order diterima di SoleCraft Lab')
	`

	order.Items = make([]domain.OrderItem, 0, len(items))
	for i, input := range items {
		var item domain.OrderItem
		if err := tx.QueryRow(ctx, insertItemQ,
			order.ID, i+1, input.ShoeBrandModel, input.ShoeSize, input.InitialColor,
			input.Services, input.SpecialNotes, input.WorkflowType, input.RequiresApproval, input.ApprovalStatus,
		).Scan(
			&item.ID, &item.OrderID, &item.ItemIndex, &item.ShoeBrandModel, &item.ShoeSize, &item.InitialColor,
			&item.Services, &item.SpecialNotes, &item.WorkflowType, &item.RequiresApproval, &item.CurrentStage,
			&item.ApprovalStatus, &item.RevisionCount, &item.LatestRevisionNote, &item.ApprovedAt,
			&item.PendingWAEvent, &item.LastWANotifiedAt, &item.CreatedAt, &item.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("insert order item %d: %w", i+1, err)
		}
		if _, err := tx.Exec(ctx, insertStageLogQ, item.ID, createdBy); err != nil {
			return nil, fmt.Errorf("insert initial stage log: %w", err)
		}
		item.OrderCode = order.OrderCode
		order.Items = append(order.Items, item)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit create order: %w", err)
	}
	return &order, nil
}

func (r *OrderRepository) GetOrderHeaderByCode(ctx context.Context, orderCode string) (*domain.Order, error) {
	const q = `
		SELECT id, order_code, customer_name, customer_phone, customer_phone_last4, status,
		       cancel_reason, cancelled_at, pending_order_wa, last_wa_notified_at, created_by, created_at, updated_at
		FROM orders
		WHERE order_code = $1
	`
	var o domain.Order
	err := r.pool.QueryRow(ctx, q, domain.NormalizeOrderCode(orderCode)).Scan(
		&o.ID, &o.OrderCode, &o.CustomerName, &o.CustomerPhone, &o.CustomerPhoneLast,
		&o.Status, &o.CancelReason, &o.CancelledAt, &o.PendingOrderWA, &o.LastWANotifiedAt,
		&o.CreatedBy, &o.CreatedAt, &o.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("get order header by code: %w", err)
	}
	return &o, nil
}

func (r *OrderRepository) GetOrderFullByID(ctx context.Context, orderID int64) (*domain.Order, error) {
	const q = `
		SELECT id, order_code, customer_name, customer_phone, customer_phone_last4, status,
		       cancel_reason, cancelled_at, pending_order_wa, last_wa_notified_at, created_by, created_at, updated_at
		FROM orders
		WHERE id = $1
	`
	var o domain.Order
	err := r.pool.QueryRow(ctx, q, orderID).Scan(
		&o.ID, &o.OrderCode, &o.CustomerName, &o.CustomerPhone, &o.CustomerPhoneLast,
		&o.Status, &o.CancelReason, &o.CancelledAt, &o.PendingOrderWA, &o.LastWANotifiedAt,
		&o.CreatedBy, &o.CreatedAt, &o.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("get order full by id: %w", err)
	}

	items, err := r.getItemsByOrderIDs(ctx, []int64{o.ID}, true)
	if err != nil {
		return nil, err
	}
	o.Items = items[o.ID]
	if o.Items == nil {
		o.Items = []domain.OrderItem{}
	}
	return &o, nil
}

func (r *OrderRepository) GetOrderFullByCode(ctx context.Context, orderCode string) (*domain.Order, error) {
	header, err := r.GetOrderHeaderByCode(ctx, orderCode)
	if err != nil {
		return nil, err
	}
	items, err := r.getItemsByOrderIDs(ctx, []int64{header.ID}, true)
	if err != nil {
		return nil, err
	}
	header.Items = items[header.ID]
	if header.Items == nil {
		header.Items = []domain.OrderItem{}
	}
	return header, nil
}

func (r *OrderRepository) GetQueueCounts(ctx context.Context) (*AdminQueueCounts, error) {
	const q = `
		SELECT
			(SELECT COUNT(*) FROM orders o WHERE o.status = 'ACTIVE' AND (
				o.pending_order_wa = TRUE
				OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.pending_wa_event IS NOT NULL)
			)) AS needs_wa,
			(SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id = oi.order_id
				WHERE o.status = 'ACTIVE' AND oi.approval_status = 'REVISION_REQUESTED') AS revision_requested,
			(SELECT COUNT(*) FROM orders o WHERE o.status = 'ACTIVE' AND EXISTS (
				SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.current_stage <> 'PICKED_UP'
			)) AS active_workshop,
			(SELECT COUNT(*) FROM orders o WHERE o.status = 'ACTIVE' AND EXISTS (
				SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.current_stage = 'READY_FOR_PICKUP'
			)) AS ready_for_pickup,
			(SELECT COUNT(*) FROM orders o WHERE o.status = 'ACTIVE' AND NOT EXISTS (
				SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.current_stage <> 'PICKED_UP'
			)) AS completed
	`
	var c AdminQueueCounts
	if err := r.pool.QueryRow(ctx, q).Scan(
		&c.NeedsWA, &c.RevisionRequested, &c.ActiveWorkshop, &c.ReadyForPickup, &c.Completed,
	); err != nil {
		return nil, fmt.Errorf("get admin queue counts: %w", err)
	}
	return &c, nil
}

func (r *OrderRepository) ListOrders(ctx context.Context, filter OrderListFilter) ([]domain.Order, error) {
	if filter.Limit <= 0 || filter.Limit > 100 {
		filter.Limit = 50
	}
	if filter.Offset < 0 {
		filter.Offset = 0
	}

	var conditions []string
	var args []any
	argIdx := 1

	switch strings.ToUpper(strings.TrimSpace(filter.Queue)) {
	case "NEEDS_WA":
		conditions = append(conditions, `o.status = 'ACTIVE' AND (o.pending_order_wa = TRUE OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.pending_wa_event IS NOT NULL))`)
	case "REVISION_REQUESTED":
		conditions = append(conditions, `o.status = 'ACTIVE' AND EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.approval_status = 'REVISION_REQUESTED')`)
	case "ACTIVE":
		conditions = append(conditions, `o.status = 'ACTIVE' AND EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.current_stage <> 'PICKED_UP')`)
	case "READY":
		conditions = append(conditions, `o.status = 'ACTIVE' AND EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.current_stage = 'READY_FOR_PICKUP')`)
	case "COMPLETED":
		conditions = append(conditions, `o.status = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.current_stage <> 'PICKED_UP')`)
	case "CANCELLED":
		conditions = append(conditions, `o.status = 'CANCELLED'`)
	default:
		// ALL orders
	}

	if q := strings.TrimSpace(filter.Search); q != "" {
		like := "%" + q + "%"
		conditions = append(conditions, fmt.Sprintf(`(
			o.order_code ILIKE $%d OR
			o.customer_name ILIKE $%d OR
			o.customer_phone ILIKE $%d OR
			EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.shoe_brand_model ILIKE $%d)
		)`, argIdx, argIdx, argIdx, argIdx))
		args = append(args, like)
		argIdx++
	}

	whereClause := ""
	if len(conditions) > 0 {
		whereClause = "WHERE " + strings.Join(conditions, " AND ")
	}

	query := fmt.Sprintf(`
		SELECT o.id, o.order_code, o.customer_name, o.customer_phone, o.customer_phone_last4, o.status,
		       o.cancel_reason, o.cancelled_at, o.pending_order_wa, o.last_wa_notified_at, o.created_by, o.created_at, o.updated_at
		FROM orders o
		%s
		ORDER BY o.updated_at DESC, o.id DESC
		LIMIT $%d OFFSET $%d
	`, whereClause, argIdx, argIdx+1)
	args = append(args, filter.Limit, filter.Offset)

	rows, err := r.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list orders: %w", err)
	}
	defer rows.Close()

	orders := make([]domain.Order, 0)
	orderIDs := make([]int64, 0)
	for rows.Next() {
		var o domain.Order
		if err := rows.Scan(
			&o.ID, &o.OrderCode, &o.CustomerName, &o.CustomerPhone, &o.CustomerPhoneLast,
			&o.Status, &o.CancelReason, &o.CancelledAt, &o.PendingOrderWA, &o.LastWANotifiedAt,
			&o.CreatedBy, &o.CreatedAt, &o.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan order: %w", err)
		}
		orders = append(orders, o)
		orderIDs = append(orderIDs, o.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if len(orderIDs) == 0 {
		return orders, nil
	}

	itemsByOrder, err := r.getItemsByOrderIDs(ctx, orderIDs, true)
	if err != nil {
		return nil, err
	}
	for i := range orders {
		orders[i].Items = itemsByOrder[orders[i].ID]
		if orders[i].Items == nil {
			orders[i].Items = []domain.OrderItem{}
		}
	}
	return orders, nil
}

func (r *OrderRepository) ListStaffItems(ctx context.Context, filter StaffItemFilter) ([]domain.OrderItem, error) {
	conditions := []string{`o.status = 'ACTIVE'`}
	var args []any
	argIdx := 1

	if !filter.IncludePicked {
		conditions = append(conditions, `oi.current_stage <> 'PICKED_UP'`)
	}
	if s := strings.ToUpper(strings.TrimSpace(filter.Stage)); s != "" && s != "ALL" {
		conditions = append(conditions, fmt.Sprintf(`oi.current_stage = $%d`, argIdx))
		args = append(args, s)
		argIdx++
	}
	if a := strings.ToUpper(strings.TrimSpace(filter.ApprovalStatus)); a != "" && a != "ALL" {
		conditions = append(conditions, fmt.Sprintf(`oi.approval_status = $%d`, argIdx))
		args = append(args, a)
		argIdx++
	}
	if q := strings.TrimSpace(filter.Search); q != "" {
		like := "%" + q + "%"
		conditions = append(conditions, fmt.Sprintf(`(
			o.order_code ILIKE $%d OR
			oi.shoe_brand_model ILIKE $%d OR
			oi.initial_color ILIKE $%d OR
			o.customer_name ILIKE $%d
		)`, argIdx, argIdx, argIdx, argIdx))
		args = append(args, like)
		argIdx++
	}

	query := fmt.Sprintf(`
		SELECT oi.id, oi.order_id, o.order_code, o.customer_name, o.status, oi.item_index,
		       oi.shoe_brand_model, oi.shoe_size, oi.initial_color, oi.services, oi.special_notes,
		       oi.workflow_type, oi.requires_approval, oi.current_stage, oi.approval_status,
		       oi.revision_count, oi.latest_revision_note, oi.approved_at, oi.pending_wa_event,
		       oi.last_wa_notified_at, oi.created_at, oi.updated_at
		FROM order_items oi
		JOIN orders o ON o.id = oi.order_id
		WHERE %s
		ORDER BY
			CASE WHEN oi.approval_status = 'REVISION_REQUESTED' THEN 0 ELSE 1 END ASC,
			oi.updated_at DESC,
			oi.id DESC
		LIMIT 150
	`, strings.Join(conditions, " AND "))

	rows, err := r.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list staff items: %w", err)
	}
	defer rows.Close()

	items := make([]domain.OrderItem, 0)
	itemIDs := make([]int64, 0)
	for rows.Next() {
		var item domain.OrderItem
		if err := rows.Scan(
			&item.ID, &item.OrderID, &item.OrderCode, &item.CustomerName, &item.OrderStatus, &item.ItemIndex,
			&item.ShoeBrandModel, &item.ShoeSize, &item.InitialColor, &item.Services, &item.SpecialNotes,
			&item.WorkflowType, &item.RequiresApproval, &item.CurrentStage, &item.ApprovalStatus,
			&item.RevisionCount, &item.LatestRevisionNote, &item.ApprovedAt, &item.PendingWAEvent,
			&item.LastWANotifiedAt, &item.CreatedAt, &item.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan staff item: %w", err)
		}
		items = append(items, item)
		itemIDs = append(itemIDs, item.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if len(itemIDs) == 0 {
		return items, nil
	}

	photosMap, err := r.getPhotosByItemIDs(ctx, itemIDs)
	if err != nil {
		return nil, err
	}
	for i := range items {
		items[i].Photos = photosMap[items[i].ID]
		if items[i].Photos == nil {
			items[i].Photos = []domain.ItemPhoto{}
		}
	}
	return items, nil
}

func (r *OrderRepository) GetItemDetail(ctx context.Context, itemID int64) (*domain.OrderItem, error) {
	const q = `
		SELECT oi.id, oi.order_id, o.order_code, o.customer_name, o.customer_phone, o.status, oi.item_index,
		       oi.shoe_brand_model, oi.shoe_size, oi.initial_color, oi.services, oi.special_notes,
		       oi.workflow_type, oi.requires_approval, oi.current_stage, oi.approval_status,
		       oi.revision_count, oi.latest_revision_note, oi.approved_at, oi.pending_wa_event,
		       oi.last_wa_notified_at, oi.created_at, oi.updated_at
		FROM order_items oi
		JOIN orders o ON o.id = oi.order_id
		WHERE oi.id = $1
	`
	var item domain.OrderItem
	err := r.pool.QueryRow(ctx, q, itemID).Scan(
		&item.ID, &item.OrderID, &item.OrderCode, &item.CustomerName, &item.CustomerPhone, &item.OrderStatus, &item.ItemIndex,
		&item.ShoeBrandModel, &item.ShoeSize, &item.InitialColor, &item.Services, &item.SpecialNotes,
		&item.WorkflowType, &item.RequiresApproval, &item.CurrentStage, &item.ApprovalStatus,
		&item.RevisionCount, &item.LatestRevisionNote, &item.ApprovedAt, &item.PendingWAEvent,
		&item.LastWANotifiedAt, &item.CreatedAt, &item.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("get item detail: %w", err)
	}

	itemIDs := []int64{item.ID}
	photos, err := r.getPhotosByItemIDs(ctx, itemIDs)
	if err != nil {
		return nil, err
	}
	stageLogs, err := r.getStageLogsByItemIDs(ctx, itemIDs)
	if err != nil {
		return nil, err
	}
	approvalLogs, err := r.getApprovalLogsByItemIDs(ctx, itemIDs)
	if err != nil {
		return nil, err
	}

	item.Photos = photos[item.ID]
	item.StageLogs = stageLogs[item.ID]
	item.ApprovalLogs = approvalLogs[item.ID]
	return &item, nil
}

func (r *OrderRepository) LockAndAdvanceStage(
	ctx context.Context,
	itemID int64,
	targetStage domain.Stage,
	actorUser domain.User,
	note string,
	uploadFn func(item domain.OrderItem) (*storage.UploadedObject, error),
) (*domain.OrderItem, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, fmt.Errorf("begin advance tx: %w", err)
	}
	defer tx.Rollback(ctx)

	item, err := r.lockItemForUpdate(ctx, tx, itemID)
	if err != nil {
		return nil, err
	}

	hasPhoto := uploadFn != nil
	if err := domain.ValidateStageTransition(*item, targetStage, actorUser.Role, hasPhoto); err != nil {
		return nil, err
	}

	var uploaded *storage.UploadedObject
	if uploadFn != nil {
		uploaded, err = uploadFn(*item)
		if err != nil {
			return nil, err
		}
	}

	nextApproval := item.ApprovalStatus
	var nextWAEvent *string
	if targetStage == domain.StageSketchBasecoat {
		nextApproval = domain.ApprovalWaitingApproval
		ev := string(domain.WAEventApprovalNeeded)
		nextWAEvent = &ev
	} else if targetStage == domain.StageReadyForPickup {
		ev := string(domain.WAEventReadyForPickup)
		nextWAEvent = &ev
	} else if targetStage == domain.StagePickedUp {
		nextWAEvent = nil
	}

	const updateQ = `
		UPDATE order_items
		SET current_stage = $2,
		    approval_status = $3,
		    pending_wa_event = $4,
		    updated_at = NOW()
		WHERE id = $1
	`
	if _, err := tx.Exec(ctx, updateQ, item.ID, targetStage, nextApproval, nextWAEvent); err != nil {
		return nil, fmt.Errorf("update item stage: %w", err)
	}

	if _, err := tx.Exec(ctx, `UPDATE orders SET updated_at = NOW() WHERE id = $1`, item.OrderID); err != nil {
		return nil, fmt.Errorf("touch order timestamp: %w", err)
	}

	if uploaded != nil {
		const photoQ = `
			INSERT INTO item_photos (order_item_id, stage, storage_key, public_url, mime_type, size_bytes, uploaded_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
		`
		if _, err := tx.Exec(ctx, photoQ, item.ID, targetStage, uploaded.StorageKey, uploaded.PublicURL, uploaded.MimeType, uploaded.SizeBytes, actorUser.ID); err != nil {
			return nil, fmt.Errorf("insert item photo: %w", err)
		}
	}

	fromStage := string(item.CurrentStage)
	const logQ = `
		INSERT INTO stage_logs (order_item_id, from_stage, to_stage, actor_user_id, note)
		VALUES ($1, $2, $3, $4, $5)
	`
	if _, err := tx.Exec(ctx, logQ, item.ID, fromStage, targetStage, actorUser.ID, strings.TrimSpace(note)); err != nil {
		return nil, fmt.Errorf("insert stage log: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit advance tx: %w", err)
	}
	return r.GetItemDetail(ctx, item.ID)
}

func (r *OrderRepository) LockAndReuploadSketch(
	ctx context.Context,
	itemID int64,
	actorUser domain.User,
	note string,
	uploadFn func(item domain.OrderItem) (*storage.UploadedObject, error),
) (*domain.OrderItem, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, fmt.Errorf("begin reupload sketch tx: %w", err)
	}
	defer tx.Rollback(ctx)

	item, err := r.lockItemForUpdate(ctx, tx, itemID)
	if err != nil {
		return nil, err
	}

	if err := domain.ValidateSketchReupload(*item, uploadFn != nil); err != nil {
		return nil, err
	}

	uploaded, err := uploadFn(*item)
	if err != nil {
		return nil, err
	}

	ev := string(domain.WAEventApprovalNeeded)
	const updateQ = `
		UPDATE order_items
		SET approval_status = 'WAITING_APPROVAL',
		    pending_wa_event = $2,
		    updated_at = NOW()
		WHERE id = $1
	`
	if _, err := tx.Exec(ctx, updateQ, item.ID, ev); err != nil {
		return nil, fmt.Errorf("reset approval_status after revision: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE orders SET updated_at = NOW() WHERE id = $1`, item.OrderID); err != nil {
		return nil, fmt.Errorf("touch order timestamp: %w", err)
	}

	const photoQ = `
		INSERT INTO item_photos (order_item_id, stage, storage_key, public_url, mime_type, size_bytes, uploaded_by)
		VALUES ($1, 'SKETCH_BASECOAT', $2, $3, $4, $5, $6)
	`
	if _, err := tx.Exec(ctx, photoQ, item.ID, uploaded.StorageKey, uploaded.PublicURL, uploaded.MimeType, uploaded.SizeBytes, actorUser.ID); err != nil {
		return nil, fmt.Errorf("insert revised sketch photo: %w", err)
	}

	logNote := strings.TrimSpace(note)
	if logNote == "" {
		logNote = fmt.Sprintf("Upload ulang foto revisi #%d untuk persetujuan customer", item.RevisionCount)
	}
	const logQ = `
		INSERT INTO stage_logs (order_item_id, from_stage, to_stage, actor_user_id, note)
		VALUES ($1, 'SKETCH_BASECOAT', 'SKETCH_BASECOAT', $2, $3)
	`
	if _, err := tx.Exec(ctx, logQ, item.ID, actorUser.ID, logNote); err != nil {
		return nil, fmt.Errorf("insert sketch reupload stage log: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit reupload sketch tx: %w", err)
	}
	return r.GetItemDetail(ctx, item.ID)
}

func (r *OrderRepository) AddSupplementalPhoto(
	ctx context.Context,
	itemID int64,
	actorUser domain.User,
	uploadFn func(item domain.OrderItem) (*storage.UploadedObject, error),
) (*domain.OrderItem, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, fmt.Errorf("begin photo tx: %w", err)
	}
	defer tx.Rollback(ctx)

	item, err := r.lockItemForUpdate(ctx, tx, itemID)
	if err != nil {
		return nil, err
	}
	if item.OrderStatus == domain.OrderStatusCancelled {
		return nil, domain.ErrOrderCancelled
	}

	uploaded, err := uploadFn(*item)
	if err != nil {
		return nil, err
	}

	const photoQ = `
		INSERT INTO item_photos (order_item_id, stage, storage_key, public_url, mime_type, size_bytes, uploaded_by)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
	`
	if _, err := tx.Exec(ctx, photoQ, item.ID, item.CurrentStage, uploaded.StorageKey, uploaded.PublicURL, uploaded.MimeType, uploaded.SizeBytes, actorUser.ID); err != nil {
		return nil, fmt.Errorf("insert photo: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE order_items SET updated_at = NOW() WHERE id = $1`, item.ID); err != nil {
		return nil, fmt.Errorf("touch item: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit photo tx: %w", err)
	}
	return r.GetItemDetail(ctx, item.ID)
}

func (r *OrderRepository) DeleteItemPhoto(
	ctx context.Context,
	itemID int64,
	photoID int64,
	actorUser domain.User,
) (string, *domain.OrderItem, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return "", nil, fmt.Errorf("begin delete photo tx: %w", err)
	}
	defer tx.Rollback(ctx)

	item, err := r.lockItemForUpdate(ctx, tx, itemID)
	if err != nil {
		return "", nil, err
	}

	var photo domain.ItemPhoto
	err = tx.QueryRow(ctx, `
		SELECT id, order_item_id, stage, storage_key, public_url, mime_type, size_bytes, uploaded_by, created_at
		FROM item_photos
		WHERE id = $1 AND order_item_id = $2
	`, photoID, item.ID).Scan(
		&photo.ID, &photo.OrderItemID, &photo.Stage, &photo.StorageKey,
		&photo.PublicURL, &photo.MimeType, &photo.SizeBytes, &photo.UploadedBy, &photo.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil, domain.ErrNotFound
	}
	if err != nil {
		return "", nil, fmt.Errorf("load target photo: %w", err)
	}

	var stagePhotoCount int
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM item_photos WHERE order_item_id = $1 AND stage = $2
	`, item.ID, photo.Stage).Scan(&stagePhotoCount); err != nil {
		return "", nil, fmt.Errorf("count stage photos: %w", err)
	}

	if err := domain.ValidatePhotoDelete(*item, photo, actorUser.Role, stagePhotoCount); err != nil {
		return "", nil, err
	}

	if _, err := tx.Exec(ctx, `DELETE FROM item_photos WHERE id = $1 AND order_item_id = $2`, photo.ID, item.ID); err != nil {
		return "", nil, fmt.Errorf("delete photo row: %w", err)
	}

	fromStage := string(item.CurrentStage)
	logNote := fmt.Sprintf("Hapus foto tahap %s", photo.Stage)
	if _, err := tx.Exec(ctx, `
		INSERT INTO stage_logs (order_item_id, from_stage, to_stage, actor_user_id, note)
		VALUES ($1, $2, $3, $4, $5)
	`, item.ID, fromStage, item.CurrentStage, actorUser.ID, logNote); err != nil {
		return "", nil, fmt.Errorf("log photo delete: %w", err)
	}

	if _, err := tx.Exec(ctx, `UPDATE order_items SET updated_at = NOW() WHERE id = $1`, item.ID); err != nil {
		return "", nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return "", nil, fmt.Errorf("commit delete photo tx: %w", err)
	}

	updated, err := r.GetItemDetail(ctx, item.ID)
	return photo.StorageKey, updated, err
}

func (r *OrderRepository) ReplaceItemPhoto(
	ctx context.Context,
	itemID int64,
	photoID int64,
	actorUser domain.User,
	uploadFn func(item domain.OrderItem, photoStage domain.Stage) (*storage.UploadedObject, error),
) (string, *domain.OrderItem, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return "", nil, fmt.Errorf("begin replace photo tx: %w", err)
	}
	defer tx.Rollback(ctx)

	item, err := r.lockItemForUpdate(ctx, tx, itemID)
	if err != nil {
		return "", nil, err
	}

	var photo domain.ItemPhoto
	err = tx.QueryRow(ctx, `
		SELECT id, order_item_id, stage, storage_key, public_url, mime_type, size_bytes, uploaded_by, created_at
		FROM item_photos
		WHERE id = $1 AND order_item_id = $2
	`, photoID, item.ID).Scan(
		&photo.ID, &photo.OrderItemID, &photo.Stage, &photo.StorageKey,
		&photo.PublicURL, &photo.MimeType, &photo.SizeBytes, &photo.UploadedBy, &photo.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil, domain.ErrNotFound
	}
	if err != nil {
		return "", nil, fmt.Errorf("load target photo: %w", err)
	}

	if err := domain.ValidatePhotoReplace(*item, photo, actorUser.Role); err != nil {
		return "", nil, err
	}

	uploaded, err := uploadFn(*item, photo.Stage)
	if err != nil {
		return "", nil, err
	}

	if _, err := tx.Exec(ctx, `
		UPDATE item_photos
		SET storage_key = $2,
		    public_url = $3,
		    mime_type = $4,
		    size_bytes = $5,
		    uploaded_by = $6,
		    created_at = NOW()
		WHERE id = $1
	`, photo.ID, uploaded.StorageKey, uploaded.PublicURL, uploaded.MimeType, uploaded.SizeBytes, actorUser.ID); err != nil {
		return "", nil, fmt.Errorf("update photo row: %w", err)
	}

	fromStage := string(item.CurrentStage)
	logNote := fmt.Sprintf("Ganti foto tahap %s", photo.Stage)
	if _, err := tx.Exec(ctx, `
		INSERT INTO stage_logs (order_item_id, from_stage, to_stage, actor_user_id, note)
		VALUES ($1, $2, $3, $4, $5)
	`, item.ID, fromStage, item.CurrentStage, actorUser.ID, logNote); err != nil {
		return "", nil, fmt.Errorf("log photo replace: %w", err)
	}

	if _, err := tx.Exec(ctx, `UPDATE order_items SET updated_at = NOW() WHERE id = $1`, item.ID); err != nil {
		return "", nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return "", nil, fmt.Errorf("commit replace photo tx: %w", err)
	}

	updated, err := r.GetItemDetail(ctx, item.ID)
	return photo.StorageKey, updated, err
}

func (r *OrderRepository) AdminRevertItemStage(
	ctx context.Context,
	itemID int64,
	actorUser domain.User,
	reason string,
) (*domain.OrderItem, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, fmt.Errorf("begin revert stage tx: %w", err)
	}
	defer tx.Rollback(ctx)

	item, err := r.lockItemForUpdate(ctx, tx, itemID)
	if err != nil {
		return nil, err
	}

	prevStage, nextApproval, err := domain.ValidateAdminStageRevert(*item, actorUser.Role, reason)
	if err != nil {
		return nil, err
	}

	if _, err := tx.Exec(ctx, `
		UPDATE order_items
		SET current_stage = $2,
		    approval_status = $3,
		    pending_wa_event = NULL,
		    updated_at = NOW()
		WHERE id = $1
	`, item.ID, prevStage, nextApproval); err != nil {
		return nil, fmt.Errorf("revert item stage: %w", err)
	}

	if _, err := tx.Exec(ctx, `UPDATE orders SET updated_at = NOW() WHERE id = $1`, item.OrderID); err != nil {
		return nil, fmt.Errorf("touch order on revert: %w", err)
	}

	fromStage := string(item.CurrentStage)
	auditNote := fmt.Sprintf("[KOREKSI ADMIN] %s", strings.TrimSpace(reason))
	if _, err := tx.Exec(ctx, `
		INSERT INTO stage_logs (order_item_id, from_stage, to_stage, actor_user_id, note)
		VALUES ($1, $2, $3, $4, $5)
	`, item.ID, fromStage, prevStage, actorUser.ID, auditNote); err != nil {
		return nil, fmt.Errorf("log stage revert: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit revert stage tx: %w", err)
	}
	return r.GetItemDetail(ctx, item.ID)
}

func (r *OrderRepository) CustomerApprove(
	ctx context.Context,
	expectedOrderID int64,
	itemID int64,
	clientIP string,
	userAgent string,
) (*domain.OrderItem, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, fmt.Errorf("begin approve tx: %w", err)
	}
	defer tx.Rollback(ctx)

	item, err := r.lockItemForUpdate(ctx, tx, itemID)
	if err != nil {
		return nil, err
	}
	if item.OrderID != expectedOrderID {
		return nil, domain.ErrNotFound
	}

	alreadyApproved, err := domain.ValidateCustomerApprove(*item)
	if err != nil {
		return nil, err
	}
	if alreadyApproved {
		// Idempotent repeat tap
		_ = tx.Commit(ctx)
		return r.GetItemDetail(ctx, item.ID)
	}

	const updateQ = `
		UPDATE order_items
		SET approval_status = 'APPROVED',
		    approved_at = NOW(),
		    pending_wa_event = NULL,
		    updated_at = NOW()
		WHERE id = $1
	`
	if _, err := tx.Exec(ctx, updateQ, item.ID); err != nil {
		return nil, fmt.Errorf("approve item: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE orders SET updated_at = NOW() WHERE id = $1`, item.OrderID); err != nil {
		return nil, fmt.Errorf("touch order on approve: %w", err)
	}

	const logQ = `
		INSERT INTO approval_logs (order_item_id, action, revision_number, note, client_ip, user_agent)
		VALUES ($1, 'APPROVED', $2, 'Customer menyetujui sketsa / cat dasar untuk lanjut finishing', $3, $4)
	`
	if _, err := tx.Exec(ctx, logQ, item.ID, item.RevisionCount, clientIP, userAgent); err != nil {
		return nil, fmt.Errorf("insert approval log: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit approve tx: %w", err)
	}
	return r.GetItemDetail(ctx, item.ID)
}

func (r *OrderRepository) CustomerRequestRevision(
	ctx context.Context,
	expectedOrderID int64,
	itemID int64,
	note string,
	clientIP string,
	userAgent string,
) (*domain.OrderItem, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, fmt.Errorf("begin revision tx: %w", err)
	}
	defer tx.Rollback(ctx)

	item, err := r.lockItemForUpdate(ctx, tx, itemID)
	if err != nil {
		return nil, err
	}
	if item.OrderID != expectedOrderID {
		return nil, domain.ErrNotFound
	}

	if err := domain.ValidateCustomerRevision(*item, note); err != nil {
		return nil, err
	}

	trimmedNote := strings.TrimSpace(note)
	newCount := item.RevisionCount + 1

	const updateQ = `
		UPDATE order_items
		SET approval_status = 'REVISION_REQUESTED',
		    revision_count = $2,
		    latest_revision_note = $3,
		    pending_wa_event = NULL,
		    updated_at = NOW()
		WHERE id = $1
	`
	if _, err := tx.Exec(ctx, updateQ, item.ID, newCount, trimmedNote); err != nil {
		return nil, fmt.Errorf("set revision requested: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE orders SET updated_at = NOW() WHERE id = $1`, item.OrderID); err != nil {
		return nil, fmt.Errorf("touch order on revision: %w", err)
	}

	const logQ = `
		INSERT INTO approval_logs (order_item_id, action, revision_number, note, client_ip, user_agent)
		VALUES ($1, 'REVISION_REQUESTED', $2, $3, $4, $5)
	`
	if _, err := tx.Exec(ctx, logQ, item.ID, newCount, trimmedNote, clientIP, userAgent); err != nil {
		return nil, fmt.Errorf("insert revision log: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit revision tx: %w", err)
	}
	return r.GetItemDetail(ctx, item.ID)
}

func (r *OrderRepository) PickupAllReadyInOrder(ctx context.Context, orderID int64, actorUserID int64) (*domain.Order, int, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, 0, fmt.Errorf("begin pickup-all tx: %w", err)
	}
	defer tx.Rollback(ctx)

	var status domain.OrderStatus
	if err := tx.QueryRow(ctx, `SELECT status FROM orders WHERE id = $1 FOR UPDATE`, orderID).Scan(&status); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, 0, domain.ErrNotFound
		}
		return nil, 0, err
	}
	if status == domain.OrderStatusCancelled {
		return nil, 0, domain.ErrOrderCancelled
	}

	rows, err := tx.Query(ctx, `
		UPDATE order_items
		SET current_stage = 'PICKED_UP',
		    pending_wa_event = NULL,
		    updated_at = NOW()
		WHERE order_id = $1 AND current_stage = 'READY_FOR_PICKUP'
		RETURNING id
	`, orderID)
	if err != nil {
		return nil, 0, fmt.Errorf("bulk pickup order items: %w", err)
	}
	var updatedIDs []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, 0, err
		}
		updatedIDs = append(updatedIDs, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}

	for _, id := range updatedIDs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO stage_logs (order_item_id, from_stage, to_stage, actor_user_id, note)
			VALUES ($1, 'READY_FOR_PICKUP', 'PICKED_UP', $2, 'Diserahkan ke customer (Tandai Semua Diambil)')
		`, id, actorUserID); err != nil {
			return nil, 0, fmt.Errorf("insert bulk pickup stage log: %w", err)
		}
	}

	if len(updatedIDs) > 0 {
		if _, err := tx.Exec(ctx, `UPDATE orders SET updated_at = NOW() WHERE id = $1`, orderID); err != nil {
			return nil, 0, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, 0, fmt.Errorf("commit pickup-all tx: %w", err)
	}

	order, err := r.GetOrderFullByID(ctx, orderID)
	return order, len(updatedIDs), err
}

func (r *OrderRepository) UpdateOrderDetails(ctx context.Context, orderID int64, customerName *string, normalizedPhone *string, phoneLast4 *string) (*domain.Order, error) {
	const q = `
		UPDATE orders
		SET customer_name = COALESCE($2, customer_name),
		    customer_phone = COALESCE($3, customer_phone),
		    customer_phone_last4 = COALESCE($4, customer_phone_last4),
		    updated_at = NOW()
		WHERE id = $1
		RETURNING id
	`
	var id int64
	err := r.pool.QueryRow(ctx, q, orderID, customerName, normalizedPhone, phoneLast4).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("update order details: %w", err)
	}
	return r.GetOrderFullByID(ctx, id)
}

func (r *OrderRepository) UpdateOrderItemDetails(
	ctx context.Context,
	itemID int64,
	shoeBrandModel *string,
	shoeSize *string,
	initialColor *string,
	specialNotes *string,
	services []string,
) (*domain.OrderItem, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	item, err := r.lockItemForUpdate(ctx, tx, itemID)
	if err != nil {
		return nil, err
	}
	if item.OrderStatus == domain.OrderStatusCancelled {
		return nil, domain.ErrOrderCancelled
	}

	newServices := item.Services
	newWorkflow := item.WorkflowType
	newReqApproval := item.RequiresApproval
	newApprovalStatus := item.ApprovalStatus

	if len(services) > 0 {
		cleaned, wf, reqApp, appStatus, err := domain.ValidateAndClassifyServices(services)
		if err != nil {
			return nil, err
		}
		// Only allow changing workflow type while shoe is still in RECEIVED or DEEP_CLEAN
		if wf != item.WorkflowType && item.CurrentStage != domain.StageReceived && item.CurrentStage != domain.StageDeepClean {
			return nil, fmt.Errorf("%w: workflow cannot change once shoe has passed Deep Clean", domain.ErrConflict)
		}
		newServices = cleaned
		if wf != item.WorkflowType {
			newWorkflow = wf
			newReqApproval = reqApp
			newApprovalStatus = appStatus
		}
	}

	const q = `
		UPDATE order_items
		SET shoe_brand_model = COALESCE($2, shoe_brand_model),
		    shoe_size = COALESCE($3, shoe_size),
		    initial_color = COALESCE($4, initial_color),
		    special_notes = COALESCE($5, special_notes),
		    services = $6,
		    workflow_type = $7,
		    requires_approval = $8,
		    approval_status = $9,
		    updated_at = NOW()
		WHERE id = $1
	`
	if _, err := tx.Exec(ctx, q, item.ID, shoeBrandModel, shoeSize, initialColor, specialNotes, newServices, newWorkflow, newReqApproval, newApprovalStatus); err != nil {
		return nil, fmt.Errorf("update item details: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE orders SET updated_at = NOW() WHERE id = $1`, item.OrderID); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return r.GetItemDetail(ctx, item.ID)
}

func (r *OrderRepository) CancelOrder(ctx context.Context, orderID int64, reason string) (*domain.Order, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var id int64
	err = tx.QueryRow(ctx, `
		UPDATE orders
		SET status = 'CANCELLED',
		    cancel_reason = $2,
		    cancelled_at = NOW(),
		    pending_order_wa = FALSE,
		    updated_at = NOW()
		WHERE id = $1
		RETURNING id
	`, orderID, strings.TrimSpace(reason)).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("cancel order: %w", err)
	}

	if _, err := tx.Exec(ctx, `UPDATE order_items SET pending_wa_event = NULL, updated_at = NOW() WHERE order_id = $1`, orderID); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return r.GetOrderFullByID(ctx, orderID)
}

func (r *OrderRepository) AckWANotification(ctx context.Context, targetType string, targetID int64) error {
	switch strings.ToUpper(strings.TrimSpace(targetType)) {
	case "ORDER":
		tag, err := r.pool.Exec(ctx, `
			UPDATE orders
			SET pending_order_wa = FALSE,
			    last_wa_notified_at = NOW(),
			    updated_at = NOW()
			WHERE id = $1
		`, targetID)
		if err != nil {
			return fmt.Errorf("ack order wa: %w", err)
		}
		if tag.RowsAffected() == 0 {
			return domain.ErrNotFound
		}
		return nil
	case "ITEM":
		tag, err := r.pool.Exec(ctx, `
			UPDATE order_items
			SET pending_wa_event = NULL,
			    last_wa_notified_at = NOW(),
			    updated_at = NOW()
			WHERE id = $1
		`, targetID)
		if err != nil {
			return fmt.Errorf("ack item wa: %w", err)
		}
		if tag.RowsAffected() == 0 {
			return domain.ErrNotFound
		}
		return nil
	default:
		return domain.ErrInvalidInput
	}
}

func (r *OrderRepository) GetOrderSequenceState(ctx context.Context) (nextNumber int64, err error) {
	var lastVal int64
	var isCalled bool
	if err := r.pool.QueryRow(ctx, `SELECT last_value, is_called FROM order_code_seq`).Scan(&lastVal, &isCalled); err != nil {
		return 0, fmt.Errorf("read order_code_seq: %w", err)
	}
	if isCalled {
		return lastVal + 1, nil
	}
	return lastVal, nil
}

func (r *OrderRepository) SetOrderSequenceFloor(ctx context.Context, nextNumber int64) (int64, error) {
	if nextNumber < 1 {
		return 0, fmt.Errorf("%w: next_number must be >= 1", domain.ErrInvalidInput)
	}
	currentNext, err := r.GetOrderSequenceState(ctx)
	if err != nil {
		return 0, err
	}
	if nextNumber < currentNext {
		return 0, fmt.Errorf("%w: next_number (%d) cannot be lower than current sequence (%d)", domain.ErrConflict, nextNumber, currentNext)
	}
	if _, err := r.pool.Exec(ctx, `SELECT setval('order_code_seq', $1, false)`, nextNumber); err != nil {
		return 0, fmt.Errorf("set order_code_seq: %w", err)
	}
	return nextNumber, nil
}

func (r *OrderRepository) lockItemForUpdate(ctx context.Context, tx pgx.Tx, itemID int64) (*domain.OrderItem, error) {
	const q = `
		SELECT oi.id, oi.order_id, o.order_code, o.customer_name, o.status, oi.item_index,
		       oi.shoe_brand_model, oi.shoe_size, oi.initial_color, oi.services, oi.special_notes,
		       oi.workflow_type, oi.requires_approval, oi.current_stage, oi.approval_status,
		       oi.revision_count, oi.latest_revision_note, oi.approved_at, oi.pending_wa_event,
		       oi.last_wa_notified_at, oi.created_at, oi.updated_at
		FROM order_items oi
		JOIN orders o ON o.id = oi.order_id
		WHERE oi.id = $1
		FOR UPDATE OF oi
	`
	var item domain.OrderItem
	err := tx.QueryRow(ctx, q, itemID).Scan(
		&item.ID, &item.OrderID, &item.OrderCode, &item.CustomerName, &item.OrderStatus, &item.ItemIndex,
		&item.ShoeBrandModel, &item.ShoeSize, &item.InitialColor, &item.Services, &item.SpecialNotes,
		&item.WorkflowType, &item.RequiresApproval, &item.CurrentStage, &item.ApprovalStatus,
		&item.RevisionCount, &item.LatestRevisionNote, &item.ApprovedAt, &item.PendingWAEvent,
		&item.LastWANotifiedAt, &item.CreatedAt, &item.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("lock item for update: %w", err)
	}
	return &item, nil
}

func (r *OrderRepository) getItemsByOrderIDs(ctx context.Context, orderIDs []int64, includeNested bool) (map[int64][]domain.OrderItem, error) {
	const q = `
		SELECT oi.id, oi.order_id, o.order_code, oi.item_index, oi.shoe_brand_model, oi.shoe_size,
		       oi.initial_color, oi.services, oi.special_notes, oi.workflow_type, oi.requires_approval,
		       oi.current_stage, oi.approval_status, oi.revision_count, oi.latest_revision_note,
		       oi.approved_at, oi.pending_wa_event, oi.last_wa_notified_at, oi.created_at, oi.updated_at
		FROM order_items oi
		JOIN orders o ON o.id = oi.order_id
		WHERE oi.order_id = ANY($1)
		ORDER BY oi.order_id ASC, oi.item_index ASC
	`
	rows, err := r.pool.Query(ctx, q, orderIDs)
	if err != nil {
		return nil, fmt.Errorf("get items by order ids: %w", err)
	}
	defer rows.Close()

	grouped := make(map[int64][]domain.OrderItem, len(orderIDs))
	itemIDs := make([]int64, 0)
	for rows.Next() {
		var item domain.OrderItem
		if err := rows.Scan(
			&item.ID, &item.OrderID, &item.OrderCode, &item.ItemIndex, &item.ShoeBrandModel, &item.ShoeSize,
			&item.InitialColor, &item.Services, &item.SpecialNotes, &item.WorkflowType, &item.RequiresApproval,
			&item.CurrentStage, &item.ApprovalStatus, &item.RevisionCount, &item.LatestRevisionNote,
			&item.ApprovedAt, &item.PendingWAEvent, &item.LastWANotifiedAt, &item.CreatedAt, &item.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan order item: %w", err)
		}
		grouped[item.OrderID] = append(grouped[item.OrderID], item)
		itemIDs = append(itemIDs, item.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if !includeNested || len(itemIDs) == 0 {
		return grouped, nil
	}

	photosMap, err := r.getPhotosByItemIDs(ctx, itemIDs)
	if err != nil {
		return nil, err
	}
	stageLogsMap, err := r.getStageLogsByItemIDs(ctx, itemIDs)
	if err != nil {
		return nil, err
	}
	approvalLogsMap, err := r.getApprovalLogsByItemIDs(ctx, itemIDs)
	if err != nil {
		return nil, err
	}

	for orderID, items := range grouped {
		for i := range items {
			id := items[i].ID
			items[i].Photos = photosMap[id]
			if items[i].Photos == nil {
				items[i].Photos = []domain.ItemPhoto{}
			}
			items[i].StageLogs = stageLogsMap[id]
			if items[i].StageLogs == nil {
				items[i].StageLogs = []domain.StageLog{}
			}
			items[i].ApprovalLogs = approvalLogsMap[id]
			if items[i].ApprovalLogs == nil {
				items[i].ApprovalLogs = []domain.ApprovalLog{}
			}
		}
		grouped[orderID] = items
	}

	return grouped, nil
}

func (r *OrderRepository) getPhotosByItemIDs(ctx context.Context, itemIDs []int64) (map[int64][]domain.ItemPhoto, error) {
	const q = `
		SELECT p.id, p.order_item_id, p.stage, p.storage_key, p.public_url, p.mime_type,
		       p.size_bytes, p.uploaded_by, COALESCE(u.full_name, ''), p.created_at
		FROM item_photos p
		LEFT JOIN users u ON u.id = p.uploaded_by
		WHERE p.order_item_id = ANY($1)
		ORDER BY p.created_at DESC
	`
	rows, err := r.pool.Query(ctx, q, itemIDs)
	if err != nil {
		return nil, fmt.Errorf("get photos: %w", err)
	}
	defer rows.Close()

	res := make(map[int64][]domain.ItemPhoto)
	for rows.Next() {
		var p domain.ItemPhoto
		if err := rows.Scan(&p.ID, &p.OrderItemID, &p.Stage, &p.StorageKey, &p.PublicURL, &p.MimeType, &p.SizeBytes, &p.UploadedBy, &p.UploaderName, &p.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan photo: %w", err)
		}
		res[p.OrderItemID] = append(res[p.OrderItemID], p)
	}
	return res, rows.Err()
}

func (r *OrderRepository) getStageLogsByItemIDs(ctx context.Context, itemIDs []int64) (map[int64][]domain.StageLog, error) {
	const q = `
		SELECT l.id, l.order_item_id, l.from_stage, l.to_stage, l.actor_user_id, COALESCE(u.full_name, ''), l.note, l.created_at
		FROM stage_logs l
		LEFT JOIN users u ON u.id = l.actor_user_id
		WHERE l.order_item_id = ANY($1)
		ORDER BY l.created_at ASC
	`
	rows, err := r.pool.Query(ctx, q, itemIDs)
	if err != nil {
		return nil, fmt.Errorf("get stage logs: %w", err)
	}
	defer rows.Close()

	res := make(map[int64][]domain.StageLog)
	for rows.Next() {
		var l domain.StageLog
		if err := rows.Scan(&l.ID, &l.OrderItemID, &l.FromStage, &l.ToStage, &l.ActorUserID, &l.ActorName, &l.Note, &l.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan stage log: %w", err)
		}
		res[l.OrderItemID] = append(res[l.OrderItemID], l)
	}
	return res, rows.Err()
}

func (r *OrderRepository) getApprovalLogsByItemIDs(ctx context.Context, itemIDs []int64) (map[int64][]domain.ApprovalLog, error) {
	const q = `
		SELECT id, order_item_id, action, revision_number, note, client_ip, user_agent, created_at
		FROM approval_logs
		WHERE order_item_id = ANY($1)
		ORDER BY created_at DESC
	`
	rows, err := r.pool.Query(ctx, q, itemIDs)
	if err != nil {
		return nil, fmt.Errorf("get approval logs: %w", err)
	}
	defer rows.Close()

	res := make(map[int64][]domain.ApprovalLog)
	for rows.Next() {
		var l domain.ApprovalLog
		if err := rows.Scan(&l.ID, &l.OrderItemID, &l.Action, &l.RevisionNumber, &l.Note, &l.ClientIP, &l.UserAgent, &l.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan approval log: %w", err)
		}
		res[l.OrderItemID] = append(res[l.OrderItemID], l)
	}
	return res, rows.Err()
}

package handler

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"

	"solecraft-backend/internal/domain"
	"solecraft-backend/internal/middleware"
	"solecraft-backend/internal/repository"
)

type AdminHandler struct {
	orders *repository.OrderRepository
	users  *repository.UserRepository
}

func NewAdminHandler(orders *repository.OrderRepository, users *repository.UserRepository) *AdminHandler {
	return &AdminHandler{
		orders: orders,
		users:  users,
	}
}

type createOrderItemPayload struct {
	ShoeBrandModel string   `json:"shoe_brand_model" binding:"required"`
	ShoeSize       string   `json:"shoe_size" binding:"required"`
	InitialColor   string   `json:"initial_color" binding:"required"`
	Services       []string `json:"services" binding:"required"`
	SpecialNotes   string   `json:"special_notes"`
}

type createOrderRequest struct {
	CustomerName  string                   `json:"customer_name" binding:"required"`
	CustomerPhone string                   `json:"customer_phone" binding:"required"`
	Items         []createOrderItemPayload `json:"items" binding:"required,min=1"`
}

type updateOrderRequest struct {
	CustomerName  *string `json:"customer_name"`
	CustomerPhone *string `json:"customer_phone"`
	Status        string  `json:"status"`
	Cancel        bool    `json:"cancel"`
	CancelReason  string  `json:"cancel_reason"`
}

type updateOrderItemRequest struct {
	ShoeBrandModel *string  `json:"shoe_brand_model"`
	ShoeSize       *string  `json:"shoe_size"`
	InitialColor   *string  `json:"initial_color"`
	SpecialNotes   *string  `json:"special_notes"`
	Services       []string `json:"services"`
}

type ackWARequest struct {
	TargetType string `json:"target_type" binding:"required"` // ORDER | ITEM
	TargetID   int64  `json:"target_id" binding:"required"`
}

type createUserRequest struct {
	Username string      `json:"username" binding:"required"`
	FullName string      `json:"full_name" binding:"required"`
	Password string      `json:"password" binding:"required,min=6"`
	Role     domain.Role `json:"role" binding:"required"`
}

type updateUserRequest struct {
	FullName *string      `json:"full_name"`
	Role     *domain.Role `json:"role"`
	IsActive *bool        `json:"is_active"`
	Password *string      `json:"password"`
}

type sequenceUpdateRequest struct {
	NextNumber int64 `json:"next_number" binding:"required"`
}

func (h *AdminHandler) ListOrders(c *gin.Context) {
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "50"))
	offset, _ := strconv.Atoi(c.DefaultQuery("offset", "0"))

	orders, err := h.orders.ListOrders(c.Request.Context(), repository.OrderListFilter{
		Queue:  c.DefaultQuery("queue", "ALL"),
		Search: c.Query("search"),
		Limit:  limit,
		Offset: offset,
	})
	if err != nil {
		respondError(c, err)
		return
	}

	counts, err := h.orders.GetQueueCounts(c.Request.Context())
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"orders": orders,
		"counts": counts,
	})
}

func (h *AdminHandler) GetOrder(c *gin.Context) {
	orderID, err := strconv.ParseInt(c.Param("orderId"), 10, 64)
	if err != nil || orderID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID order tidak valid"})
		return
	}

	order, err := h.orders.GetOrderFullByID(c.Request.Context(), orderID)
	if err != nil {
		respondError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"order": order})
}

func (h *AdminHandler) CreateOrder(c *gin.Context) {
	staff := middleware.GetStaffUser(c)
	if staff == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Sesi login diperlukan"})
		return
	}

	var req createOrderRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Data customer dan minimal 1 sepatu wajib dilengkapi"})
		return
	}

	customerName := strings.TrimSpace(req.CustomerName)
	if customerName == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Nama customer wajib diisi"})
		return
	}

	normalizedPhone, phoneLast4, err := domain.NormalizeIndonesianPhone(req.CustomerPhone)
	if err != nil {
		respondError(c, err)
		return
	}

	itemInputs := make([]repository.CreateOrderItemInput, 0, len(req.Items))
	for idx, rawItem := range req.Items {
		brandModel := strings.TrimSpace(rawItem.ShoeBrandModel)
		size := strings.TrimSpace(rawItem.ShoeSize)
		color := strings.TrimSpace(rawItem.InitialColor)
		if brandModel == "" || size == "" || color == "" {
			c.JSON(http.StatusBadRequest, gin.H{
				"error":   "INVALID_INPUT",
				"message": fmt.Sprintf("Detail merk/model, ukuran, dan warna awal pada Sepatu #%d wajib diisi", idx+1),
			})
			return
		}

		cleanedServices, wfType, reqApproval, appStatus, err := domain.ValidateAndClassifyServices(rawItem.Services)
		if err != nil {
			respondError(c, err)
			return
		}

		itemInputs = append(itemInputs, repository.CreateOrderItemInput{
			ShoeBrandModel:   brandModel,
			ShoeSize:         size,
			InitialColor:     color,
			Services:         cleanedServices,
			SpecialNotes:     strings.TrimSpace(rawItem.SpecialNotes),
			WorkflowType:     wfType,
			RequiresApproval: reqApproval,
			ApprovalStatus:   appStatus,
		})
	}

	created, err := h.orders.CreateOrderWithItems(c.Request.Context(), customerName, normalizedPhone, phoneLast4, staff.ID, itemInputs)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusCreated, gin.H{
		"message": fmt.Sprintf("Order %s berhasil dibuat", created.OrderCode),
		"order":   created,
	})
}

func (h *AdminHandler) UpdateOrder(c *gin.Context) {
	orderID, err := strconv.ParseInt(c.Param("orderId"), 10, 64)
	if err != nil || orderID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID order tidak valid"})
		return
	}

	var req updateOrderRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Format perubahan tidak valid"})
		return
	}

	if req.Cancel || strings.EqualFold(strings.TrimSpace(req.Status), "CANCELLED") {
		reason := strings.TrimSpace(req.CancelReason)
		if reason == "" {
			reason = "Dibatalkan oleh Admin"
		}
		cancelled, err := h.orders.CancelOrder(c.Request.Context(), orderID, reason)
		if err != nil {
			respondError(c, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"message": "Order berhasil dibatalkan", "order": cancelled})
		return
	}

	var trimmedName *string
	if req.CustomerName != nil {
		n := strings.TrimSpace(*req.CustomerName)
		if n == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Nama customer tidak boleh kosong"})
			return
		}
		trimmedName = &n
	}

	var normPhone, last4 *string
	if req.CustomerPhone != nil {
		p, l4, err := domain.NormalizeIndonesianPhone(*req.CustomerPhone)
		if err != nil {
			respondError(c, err)
			return
		}
		normPhone = &p
		last4 = &l4
	}

	updated, err := h.orders.UpdateOrderDetails(c.Request.Context(), orderID, trimmedName, normPhone, last4)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "Data order berhasil diperbarui", "order": updated})
}

func (h *AdminHandler) UpdateOrderItem(c *gin.Context) {
	itemID, err := strconv.ParseInt(c.Param("itemId"), 10, 64)
	if err != nil || itemID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID sepatu tidak valid"})
		return
	}

	var req updateOrderItemRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Data perubahan sepatu tidak valid"})
		return
	}

	updated, err := h.orders.UpdateOrderItemDetails(
		c.Request.Context(),
		itemID,
		req.ShoeBrandModel,
		req.ShoeSize,
		req.InitialColor,
		req.SpecialNotes,
		req.Services,
	)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "Detail sepatu berhasil diperbarui", "item": updated})
}

func (h *AdminHandler) PickupItem(c *gin.Context) {
	staff := middleware.GetStaffUser(c)
	if staff == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Sesi login diperlukan"})
		return
	}

	itemID, err := strconv.ParseInt(c.Param("itemId"), 10, 64)
	if err != nil || itemID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID sepatu tidak valid"})
		return
	}

	updated, err := h.orders.LockAndAdvanceStage(
		c.Request.Context(),
		itemID,
		domain.StagePickedUp,
		*staff,
		"Diserahkan ke customer oleh Admin",
		nil,
	)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "Sepatu ditandai Sudah Diambil", "item": updated})
}

type revertStageRequest struct {
	Reason string `json:"reason" binding:"required"`
}

func (h *AdminHandler) RevertItemStage(c *gin.Context) {
	staff := middleware.GetStaffUser(c)
	if staff == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Sesi login diperlukan"})
		return
	}

	itemID, err := strconv.ParseInt(c.Param("itemId"), 10, 64)
	if err != nil || itemID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID sepatu tidak valid"})
		return
	}

	var req revertStageRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, domain.ErrRevertReasonRequired)
		return
	}

	updated, err := h.orders.AdminRevertItemStage(c.Request.Context(), itemID, *staff, req.Reason)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Tahap pengerjaan berhasil dimundurkan 1 langkah",
		"item":    updated,
	})
}

func (h *AdminHandler) PickupAllOrderItems(c *gin.Context) {
	staff := middleware.GetStaffUser(c)
	if staff == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Sesi login diperlukan"})
		return
	}

	orderID, err := strconv.ParseInt(c.Param("orderId"), 10, 64)
	if err != nil || orderID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID order tidak valid"})
		return
	}

	order, count, err := h.orders.PickupAllReadyInOrder(c.Request.Context(), orderID, staff.ID)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":         fmt.Sprintf("%d sepatu ditandai Sudah Diambil", count),
		"picked_up_count": count,
		"order":           order,
	})
}

func (h *AdminHandler) AckWANotification(c *gin.Context) {
	var req ackWARequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Target notifikasi WA tidak valid"})
		return
	}

	if err := h.orders.AckWANotification(c.Request.Context(), req.TargetType, req.TargetID); err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "Status notifikasi WhatsApp tercatat"})
}

func (h *AdminHandler) ListUsers(c *gin.Context) {
	users, err := h.users.List(c.Request.Context())
	if err != nil {
		respondError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"users": users})
}

func (h *AdminHandler) CreateUser(c *gin.Context) {
	var req createUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Username, nama lengkap, password (min. 6 karakter), dan role wajib diisi"})
		return
	}

	if req.Role != domain.RoleAdmin && req.Role != domain.RoleTechnician {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Role harus ADMIN atau TECHNICIAN"})
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "INTERNAL_ERROR", "message": "Gagal mengenkripsi password"})
		return
	}

	created, err := h.users.Create(c.Request.Context(), req.Username, req.FullName, string(hash), req.Role)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusCreated, gin.H{"message": "Akun staff berhasil dibuat", "user": created})
}

func (h *AdminHandler) UpdateUser(c *gin.Context) {
	staff := middleware.GetStaffUser(c)
	targetID, err := strconv.ParseInt(c.Param("userId"), 10, 64)
	if err != nil || targetID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID user tidak valid"})
		return
	}

	var req updateUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Data perubahan akun tidak valid"})
		return
	}

	if staff != nil && staff.ID == targetID && req.IsActive != nil && !*req.IsActive {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Tidak dapat menonaktifkan akun Anda sendiri yang sedang aktif"})
		return
	}

	if staff != nil && staff.ID == targetID && req.Role != nil && *req.Role != domain.RoleAdmin {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Tidak dapat menurunkan role ADMIN milik akun Anda sendiri"})
		return
	}

	if req.Role != nil && *req.Role != domain.RoleAdmin && *req.Role != domain.RoleTechnician {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Role harus ADMIN atau TECHNICIAN"})
		return
	}

	var hashPtr *string
	if req.Password != nil && strings.TrimSpace(*req.Password) != "" {
		if len(*req.Password) < 6 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Password baru minimal 6 karakter"})
			return
		}
		hBytes, err := bcrypt.GenerateFromPassword([]byte(*req.Password), bcrypt.DefaultCost)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "INTERNAL_ERROR", "message": "Gagal mengenkripsi password"})
			return
		}
		hs := string(hBytes)
		hashPtr = &hs
	}

	updated, err := h.users.Update(c.Request.Context(), targetID, req.FullName, req.Role, req.IsActive, hashPtr)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "Akun staff berhasil diperbarui", "user": updated})
}

func (h *AdminHandler) GetOrderSequence(c *gin.Context) {
	nextNum, err := h.orders.GetOrderSequenceState(c.Request.Context())
	if err != nil {
		respondError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"next_number":     nextNum,
		"next_order_code": domain.FormatOrderCode(nextNum),
	})
}

func (h *AdminHandler) SetOrderSequence(c *gin.Context) {
	var req sequenceUpdateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Nomor urut nota berikutnya wajib diisi"})
		return
	}

	nextNum, err := h.orders.SetOrderSequenceFloor(c.Request.Context(), req.NextNumber)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":         fmt.Sprintf("Nomor order berikutnya diatur ke %s", domain.FormatOrderCode(nextNum)),
		"next_number":     nextNum,
		"next_order_code": domain.FormatOrderCode(nextNum),
	})
}

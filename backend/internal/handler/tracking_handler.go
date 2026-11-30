package handler

import (
	"crypto/subtle"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/gin-gonic/gin"

	"solecraft-backend/internal/domain"
	"solecraft-backend/internal/middleware"
	"solecraft-backend/internal/repository"
)

type TrackingHandler struct {
	orders      *repository.OrderRepository
	tokens      *middleware.TokenManager
	pairLimiter *middleware.FailureRateLimiter
	ipLimiter   *middleware.FailureRateLimiter
}

func NewTrackingHandler(
	orders *repository.OrderRepository,
	tokens *middleware.TokenManager,
	pairLimiter *middleware.FailureRateLimiter,
	ipLimiter *middleware.FailureRateLimiter,
) *TrackingHandler {
	return &TrackingHandler{
		orders:      orders,
		tokens:      tokens,
		pairLimiter: pairLimiter,
		ipLimiter:   ipLimiter,
	}
}

type verifyOrderRequest struct {
	OrderCode  string `json:"order_code" binding:"required"`
	PhoneLast4 string `json:"phone_last4" binding:"required"`
}

type revisionRequest struct {
	Note string `json:"note" binding:"required"`
}

type publicApprovalLog struct {
	ID             int64     `json:"id"`
	Action         string    `json:"action"`
	RevisionNumber int       `json:"revision_number"`
	Note           string    `json:"note"`
	CreatedAt      time.Time `json:"created_at"`
}

type publicOrderSummary struct {
	TotalItems        int `json:"total_items"`
	ReadyForPickup    int `json:"ready_for_pickup"`
	PickedUp          int `json:"picked_up"`
	WaitingApproval   int `json:"waiting_approval"`
	RevisionRequested int `json:"revision_requested"`
}

func sanitizeDigits(raw string) string {
	var b strings.Builder
	for _, r := range raw {
		if unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func formatPublicOrderResponse(order *domain.Order) gin.H {
	summary := publicOrderSummary{
		TotalItems: len(order.Items),
	}

	itemsOut := make([]gin.H, 0, len(order.Items))
	for _, item := range order.Items {
		if item.CurrentStage == domain.StageReadyForPickup {
			summary.ReadyForPickup++
		}
		if item.CurrentStage == domain.StagePickedUp {
			summary.PickedUp++
		}
		if item.CurrentStage == domain.StageSketchBasecoat && item.ApprovalStatus == domain.ApprovalWaitingApproval {
			summary.WaitingApproval++
		}
		if item.ApprovalStatus == domain.ApprovalRevisionRequested {
			summary.RevisionRequested++
		}

		pubLogs := make([]publicApprovalLog, 0, len(item.ApprovalLogs))
		for _, al := range item.ApprovalLogs {
			pubLogs = append(pubLogs, publicApprovalLog{
				ID:             al.ID,
				Action:         al.Action,
				RevisionNumber: al.RevisionNumber,
				Note:           al.Note,
				CreatedAt:      al.CreatedAt,
			})
		}

		itemsOut = append(itemsOut, gin.H{
			"id":                   item.ID,
			"item_index":           item.ItemIndex,
			"shoe_brand_model":     item.ShoeBrandModel,
			"shoe_size":            item.ShoeSize,
			"initial_color":        item.InitialColor,
			"services":             item.Services,
			"special_notes":        item.SpecialNotes,
			"workflow_type":        item.WorkflowType,
			"requires_approval":    item.RequiresApproval,
			"current_stage":        item.CurrentStage,
			"approval_status":      item.ApprovalStatus,
			"revision_count":       item.RevisionCount,
			"max_revisions":        domain.MaxRevisions,
			"latest_revision_note": item.LatestRevisionNote,
			"approved_at":          item.ApprovedAt,
			"updated_at":           item.UpdatedAt,
			"photos":               item.Photos,
			"stage_logs":           item.StageLogs,
			"approval_logs":        pubLogs,
		})
	}

	return gin.H{
		"order_code":    order.OrderCode,
		"customer_name": order.CustomerName,
		"status":        order.Status,
		"cancel_reason": order.CancelReason,
		"created_at":    order.CreatedAt,
		"updated_at":    order.UpdatedAt,
		"summary":       summary,
		"items":         itemsOut,
	}
}

func (h *TrackingHandler) VerifyOrder(c *gin.Context) {
	var req verifyOrderRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Kode order dan 4 digit terakhir nomor WhatsApp wajib diisi"})
		return
	}

	orderCode := domain.NormalizeOrderCode(req.OrderCode)
	last4 := sanitizeDigits(req.PhoneLast4)
	if orderCode == "" || len(last4) != 4 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Masukkan kode order (contoh: SC-084) dan tepat 4 digit terakhir nomor WhatsApp"})
		return
	}

	ipKey := fmt.Sprintf("track_ip:%s", c.ClientIP())
	pairKey := fmt.Sprintf("track_pair:%s:%s", c.ClientIP(), orderCode)

	if allowed, retryAfter := h.ipLimiter.Allow(ipKey); !allowed {
		c.JSON(http.StatusTooManyRequests, gin.H{
			"error":               "RATE_LIMITED",
			"message":             fmt.Sprintf("Terlalu banyak percobaan verifikasi gagal. Coba lagi dalam %d menit.", int(retryAfter.Minutes())+1),
			"retry_after_seconds": int(retryAfter.Seconds()),
		})
		return
	}
	if allowed, retryAfter := h.pairLimiter.Allow(pairKey); !allowed {
		c.JSON(http.StatusTooManyRequests, gin.H{
			"error":               "RATE_LIMITED",
			"message":             fmt.Sprintf("Batas 5x percobaan verifikasi untuk kode %s tercapai. Coba lagi dalam %d menit.", orderCode, int(retryAfter.Minutes())+1),
			"retry_after_seconds": int(retryAfter.Seconds()),
		})
		return
	}

	order, err := h.orders.GetOrderFullByCode(c.Request.Context(), orderCode)
	if err != nil {
		h.ipLimiter.RecordFailure(ipKey)
		h.pairLimiter.RecordFailure(pairKey)
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "VERIFICATION_FAILED",
			"message": "Kode order atau 4 digit terakhir nomor WhatsApp tidak sesuai",
		})
		return
	}

	if subtle.ConstantTimeCompare([]byte(order.CustomerPhoneLast), []byte(last4)) != 1 {
		h.ipLimiter.RecordFailure(ipKey)
		h.pairLimiter.RecordFailure(pairKey)
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "VERIFICATION_FAILED",
			"message": "Kode order atau 4 digit terakhir nomor WhatsApp tidak sesuai",
		})
		return
	}

	h.pairLimiter.Reset(pairKey)

	token, expiresAt, err := h.tokens.IssueCustomerToken(order.ID, order.OrderCode)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "INTERNAL_ERROR", "message": "Gagal membuat sesi tracking"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"token":      token,
		"expires_at": expiresAt,
		"order":      formatPublicOrderResponse(order),
	})
}

func (h *TrackingHandler) GetOrder(c *gin.Context) {
	_, tokenOrderCode := middleware.GetCustomerOrderContext(c)
	requestedCode := domain.NormalizeOrderCode(c.Param("orderCode"))
	if requestedCode != tokenOrderCode {
		c.JSON(http.StatusForbidden, gin.H{
			"error":   "FORBIDDEN_ORDER_SCOPE",
			"message": "Sesi ini hanya berlaku untuk kode order " + tokenOrderCode + ". Silakan verifikasi ulang.",
		})
		return
	}

	order, err := h.orders.GetOrderFullByCode(c.Request.Context(), tokenOrderCode)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"order": formatPublicOrderResponse(order),
	})
}

func (h *TrackingHandler) ApproveItem(c *gin.Context) {
	orderID, orderCode := middleware.GetCustomerOrderContext(c)
	itemID, err := strconv.ParseInt(c.Param("itemId"), 10, 64)
	if err != nil || itemID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID sepatu tidak valid"})
		return
	}

	_, err = h.orders.CustomerApprove(c.Request.Context(), orderID, itemID, c.ClientIP(), c.Request.UserAgent())
	if err != nil {
		respondError(c, err)
		return
	}

	updatedOrder, err := h.orders.GetOrderFullByCode(c.Request.Context(), orderCode)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Terima kasih! Sketsa / cat dasar telah disetujui dan siap masuk tahap Finishing.",
		"order":   formatPublicOrderResponse(updatedOrder),
	})
}

func (h *TrackingHandler) RequestRevision(c *gin.Context) {
	orderID, orderCode := middleware.GetCustomerOrderContext(c)
	itemID, err := strconv.ParseInt(c.Param("itemId"), 10, 64)
	if err != nil || itemID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID sepatu tidak valid"})
		return
	}

	var req revisionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "REVISION_NOTE_REQUIRED", "message": "Catatan revisi wajib diisi"})
		return
	}

	_, err = h.orders.CustomerRequestRevision(c.Request.Context(), orderID, itemID, req.Note, c.ClientIP(), c.Request.UserAgent())
	if err != nil {
		respondError(c, err)
		return
	}

	updatedOrder, err := h.orders.GetOrderFullByCode(c.Request.Context(), orderCode)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Permintaan revisi telah dikirim ke tim workshop SoleCraft Lab.",
		"order":   formatPublicOrderResponse(updatedOrder),
	})
}

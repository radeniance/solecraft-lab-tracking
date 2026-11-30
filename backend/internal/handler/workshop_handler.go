package handler

import (
	"log"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"solecraft-backend/internal/domain"
	"solecraft-backend/internal/middleware"
	"solecraft-backend/internal/repository"
	"solecraft-backend/internal/storage"
)

type WorkshopHandler struct {
	orders  *repository.OrderRepository
	storage storage.Provider
}

func NewWorkshopHandler(orders *repository.OrderRepository, storageProvider storage.Provider) *WorkshopHandler {
	return &WorkshopHandler{
		orders:  orders,
		storage: storageProvider,
	}
}

func (h *WorkshopHandler) ListItems(c *gin.Context) {
	filter := repository.StaffItemFilter{
		Stage:          c.Query("stage"),
		ApprovalStatus: c.Query("approval_status"),
		Search:         c.Query("search"),
		IncludePicked:  c.Query("include_picked") == "true",
	}

	items, err := h.orders.ListStaffItems(c.Request.Context(), filter)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *WorkshopHandler) GetItem(c *gin.Context) {
	itemID, err := strconv.ParseInt(c.Param("itemId"), 10, 64)
	if err != nil || itemID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID sepatu tidak valid"})
		return
	}

	item, err := h.orders.GetItemDetail(c.Request.Context(), itemID)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"item": item})
}

func (h *WorkshopHandler) AdvanceStage(c *gin.Context) {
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

	var targetStage domain.Stage
	var note string
	var fileHeader *multipart.FileHeader

	if strings.HasPrefix(strings.ToLower(c.GetHeader("Content-Type")), "application/json") {
		var req struct {
			TargetStage string `json:"target_stage"`
			Note        string `json:"note"`
		}
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Format JSON tidak valid"})
			return
		}
		targetStage = domain.Stage(strings.ToUpper(strings.TrimSpace(req.TargetStage)))
		note = req.Note
	} else {
		targetStage = domain.Stage(strings.ToUpper(strings.TrimSpace(c.PostForm("target_stage"))))
		note = c.PostForm("note")
		fh, fileErr := c.FormFile("photo")
		if fileErr == nil && fh != nil {
			fileHeader = fh
		}
	}

	if targetStage == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Target tahap pengerjaan wajib dikirim"})
		return
	}

	var uploadFn func(item domain.OrderItem) (*storage.UploadedObject, error)
	if fileHeader != nil {
		uploadFn = func(item domain.OrderItem) (*storage.UploadedObject, error) {
			return storage.UploadValidatedPhoto(c.Request.Context(), h.storage, item.OrderCode, item.ID, targetStage, fileHeader)
		}
	}

	updated, err := h.orders.LockAndAdvanceStage(c.Request.Context(), itemID, targetStage, *staff, note, uploadFn)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Tahap pengerjaan berhasil diperbarui",
		"item":    updated,
	})
}

func (h *WorkshopHandler) ReuploadSketch(c *gin.Context) {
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

	fileHeader, err := c.FormFile("photo")
	if err != nil || fileHeader == nil {
		respondError(c, domain.ErrPhotoRequired)
		return
	}
	note := c.PostForm("note")

	uploadFn := func(item domain.OrderItem) (*storage.UploadedObject, error) {
		return storage.UploadValidatedPhoto(c.Request.Context(), h.storage, item.OrderCode, item.ID, domain.StageSketchBasecoat, fileHeader)
	}

	updated, err := h.orders.LockAndReuploadSketch(c.Request.Context(), itemID, *staff, note, uploadFn)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Foto revisi berhasil diunggah dan menunggu persetujuan customer",
		"item":    updated,
	})
}

func (h *WorkshopHandler) UploadPhoto(c *gin.Context) {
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

	fileHeader, err := c.FormFile("photo")
	if err != nil || fileHeader == nil {
		respondError(c, domain.ErrPhotoRequired)
		return
	}

	uploadFn := func(item domain.OrderItem) (*storage.UploadedObject, error) {
		return storage.UploadValidatedPhoto(c.Request.Context(), h.storage, item.OrderCode, item.ID, item.CurrentStage, fileHeader)
	}

	updated, err := h.orders.AddSupplementalPhoto(c.Request.Context(), itemID, *staff, uploadFn)
	if err != nil {
		respondError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Foto progres berhasil ditambahkan",
		"item":    updated,
	})
}

func (h *WorkshopHandler) DeletePhoto(c *gin.Context) {
	staff := middleware.GetStaffUser(c)
	if staff == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Sesi login diperlukan"})
		return
	}

	itemID, err := strconv.ParseInt(c.Param("itemId"), 10, 64)
	photoID, pErr := strconv.ParseInt(c.Param("photoId"), 10, 64)
	if err != nil || itemID <= 0 || pErr != nil || photoID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID sepatu atau foto tidak valid"})
		return
	}

	deletedKey, updated, err := h.orders.DeleteItemPhoto(c.Request.Context(), itemID, photoID, *staff)
	if err != nil {
		respondError(c, err)
		return
	}

	// Best-effort cleanup in object storage after DB commit succeeds
	if deletedKey != "" {
		if delErr := h.storage.Delete(c.Request.Context(), deletedKey); delErr != nil {
			log.Printf("warning: failed deleting object %s from storage: %v", deletedKey, delErr)
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Foto berhasil dihapus",
		"item":    updated,
	})
}

func (h *WorkshopHandler) ReplacePhoto(c *gin.Context) {
	staff := middleware.GetStaffUser(c)
	if staff == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Sesi login diperlukan"})
		return
	}

	itemID, err := strconv.ParseInt(c.Param("itemId"), 10, 64)
	photoID, pErr := strconv.ParseInt(c.Param("photoId"), 10, 64)
	if err != nil || itemID <= 0 || pErr != nil || photoID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "ID sepatu atau foto tidak valid"})
		return
	}

	fileHeader, err := c.FormFile("photo")
	if err != nil || fileHeader == nil {
		respondError(c, domain.ErrPhotoRequired)
		return
	}

	uploadFn := func(item domain.OrderItem, photoStage domain.Stage) (*storage.UploadedObject, error) {
		return storage.UploadValidatedPhoto(c.Request.Context(), h.storage, item.OrderCode, item.ID, photoStage, fileHeader)
	}

	oldKey, updated, err := h.orders.ReplaceItemPhoto(c.Request.Context(), itemID, photoID, *staff, uploadFn)
	if err != nil {
		respondError(c, err)
		return
	}

	if oldKey != "" {
		if delErr := h.storage.Delete(c.Request.Context(), oldKey); delErr != nil {
			log.Printf("warning: failed deleting replaced object %s from storage: %v", oldKey, delErr)
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Foto berhasil diganti",
		"item":    updated,
	})
}

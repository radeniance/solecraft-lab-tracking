package handler

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"solecraft-backend/internal/domain"
)

func respondError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, domain.ErrNotFound):
		c.JSON(http.StatusNotFound, gin.H{"error": "NOT_FOUND", "message": "Data tidak ditemukan"})
	case errors.Is(err, domain.ErrUnauthorized):
		c.JSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Autentikasi gagal"})
	case errors.Is(err, domain.ErrForbiddenRole):
		c.JSON(http.StatusForbidden, gin.H{"error": "FORBIDDEN", "message": "Akses ditolak untuk peran Anda"})
	case errors.Is(err, domain.ErrInvalidService):
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_SERVICE", "message": "Pilihan layanan sepatu tidak valid"})
	case errors.Is(err, domain.ErrInvalidPhone):
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_PHONE", "message": "Format nomor WhatsApp tidak valid (gunakan awalan 08 atau 628)"})
	case errors.Is(err, domain.ErrPhotoRequired):
		c.JSON(http.StatusBadRequest, gin.H{"error": "PHOTO_REQUIRED", "message": "Wajib mengunggah foto progres untuk tahap Sketsa / Cat Dasar"})
	case errors.Is(err, domain.ErrRevisionNoteRequired):
		c.JSON(http.StatusBadRequest, gin.H{"error": "REVISION_NOTE_REQUIRED", "message": "Catatan revisi wajib diisi"})
	case errors.Is(err, domain.ErrRevertReasonRequired):
		c.JSON(http.StatusBadRequest, gin.H{"error": "REVERT_REASON_REQUIRED", "message": "Alasan koreksi tahap wajib diisi"})
	case errors.Is(err, domain.ErrInvalidInput):
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": err.Error()})
	case errors.Is(err, domain.ErrPhotoImmutable):
		c.JSON(http.StatusConflict, gin.H{"error": "PHOTO_IMMUTABLE", "message": "Bukti foto Sketsa / Cat Dasar yang sudah disetujui customer terkunci permanen"})
	case errors.Is(err, domain.ErrCannotDeleteLastSketch):
		c.JSON(http.StatusConflict, gin.H{"error": "LAST_SKETCH_PHOTO", "message": "Tidak bisa menghapus satu-satunya foto saat menunggu approval. Gunakan fitur Ganti Foto."})
	case errors.Is(err, domain.ErrApprovalRequired):
		c.JSON(http.StatusConflict, gin.H{"error": "APPROVAL_REQUIRED", "message": "Sepatu belum disetujui customer. Tahap Finishing masih terkunci."})
	case errors.Is(err, domain.ErrInvalidTransition):
		c.JSON(http.StatusConflict, gin.H{"error": "INVALID_TRANSITION", "message": "Perubahan tahap pengerjaan tidak sesuai urutan workflow"})
	case errors.Is(err, domain.ErrInvalidApprovalState):
		c.JSON(http.StatusConflict, gin.H{"error": "INVALID_APPROVAL_STATE", "message": "Status persetujuan sepatu tidak sesuai untuk aksi ini"})
	case errors.Is(err, domain.ErrOrderCancelled):
		c.JSON(http.StatusConflict, gin.H{"error": "ORDER_CANCELLED", "message": "Order ini telah dibatalkan"})
	case errors.Is(err, domain.ErrConflict):
		c.JSON(http.StatusConflict, gin.H{"error": "CONFLICT", "message": err.Error()})
	case errors.Is(err, domain.ErrRevisionLimitReached):
		c.JSON(http.StatusUnprocessableEntity, gin.H{
			"error":   "REVISION_LIMIT_REACHED",
			"message": "Batas revisi di sistem (maks. 2x) sudah tercapai. Silakan hubungi Admin via WhatsApp.",
		})
	default:
		c.JSON(http.StatusInternalServerError, gin.H{"error": "INTERNAL_ERROR", "message": "Terjadi kesalahan pada server"})
	}
}

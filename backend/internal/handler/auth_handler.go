package handler

import (
	"fmt"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"

	"solecraft-backend/internal/middleware"
	"solecraft-backend/internal/repository"
)

type AuthHandler struct {
	users   *repository.UserRepository
	tokens  *middleware.TokenManager
	limiter *middleware.FailureRateLimiter
}

func NewAuthHandler(users *repository.UserRepository, tokens *middleware.TokenManager, limiter *middleware.FailureRateLimiter) *AuthHandler {
	return &AuthHandler{
		users:   users,
		tokens:  tokens,
		limiter: limiter,
	}
}

type loginRequest struct {
	Username string `json:"username" binding:"required"`
	Password string `json:"password" binding:"required"`
}

func (h *AuthHandler) Login(c *gin.Context) {
	var req loginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "INVALID_INPUT", "message": "Username dan password wajib diisi"})
		return
	}

	rateKey := fmt.Sprintf("login:%s:%s", c.ClientIP(), strings.ToLower(strings.TrimSpace(req.Username)))
	if allowed, retryAfter := h.limiter.Allow(rateKey); !allowed {
		c.JSON(http.StatusTooManyRequests, gin.H{
			"error":               "RATE_LIMITED",
			"message":             fmt.Sprintf("Terlalu banyak percobaan login gagal. Coba lagi dalam %d menit.", int(retryAfter.Minutes())+1),
			"retry_after_seconds": int(retryAfter.Seconds()),
		})
		return
	}

	user, err := h.users.GetByUsername(c.Request.Context(), req.Username)
	if err != nil || !user.IsActive {
		h.limiter.RecordFailure(rateKey)
		c.JSON(http.StatusUnauthorized, gin.H{"error": "INVALID_CREDENTIALS", "message": "Username atau password salah"})
		return
	}

	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
		h.limiter.RecordFailure(rateKey)
		c.JSON(http.StatusUnauthorized, gin.H{"error": "INVALID_CREDENTIALS", "message": "Username atau password salah"})
		return
	}

	h.limiter.Reset(rateKey)

	token, expiresAt, err := h.tokens.IssueStaffToken(*user)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "INTERNAL_ERROR", "message": "Gagal membuat sesi login"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"token":      token,
		"expires_at": expiresAt,
		"user":       user,
	})
}

func (h *AuthHandler) Me(c *gin.Context) {
	user := middleware.GetStaffUser(c)
	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Sesi tidak ditemukan"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"user": user})
}

package middleware

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"

	"solecraft-backend/internal/domain"
)

const (
	ContextStaffUserKey     = "staff_user"
	ContextCustomerOrderID  = "customer_order_id"
	ContextCustomerOrderKey = "customer_order_code"
)

type StaffClaims struct {
	TokenType string      `json:"token_type"`
	UserID    int64       `json:"user_id"`
	Username  string      `json:"username"`
	Role      domain.Role `json:"role"`
	jwt.RegisteredClaims
}

type CustomerClaims struct {
	TokenType string `json:"token_type"`
	OrderID   int64  `json:"order_id"`
	OrderCode string `json:"order_code"`
	jwt.RegisteredClaims
}

type TokenManager struct {
	secret      []byte
	staffTTL    time.Duration
	customerTTL time.Duration
}

type StaffLookup interface {
	GetByID(ctx context.Context, id int64) (*domain.User, error)
}

func NewTokenManager(secret string, staffTTL, customerTTL time.Duration) *TokenManager {
	return &TokenManager{
		secret:      []byte(secret),
		staffTTL:    staffTTL,
		customerTTL: customerTTL,
	}
}

func (tm *TokenManager) IssueStaffToken(user domain.User) (string, time.Time, error) {
	expiresAt := time.Now().Add(tm.staffTTL)
	claims := StaffClaims{
		TokenType: "staff",
		UserID:    user.ID,
		Username:  user.Username,
		Role:      user.Role,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   fmt.Sprintf("user:%d", user.ID),
			IssuedAt:  jwt.NewNumericDate(time.Now()),
			ExpiresAt: jwt.NewNumericDate(expiresAt),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := token.SignedString(tm.secret)
	return signed, expiresAt, err
}

func (tm *TokenManager) IssueCustomerToken(orderID int64, orderCode string) (string, time.Time, error) {
	expiresAt := time.Now().Add(tm.customerTTL)
	claims := CustomerClaims{
		TokenType: "customer",
		OrderID:   orderID,
		OrderCode: orderCode,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   fmt.Sprintf("order:%d", orderID),
			IssuedAt:  jwt.NewNumericDate(time.Now()),
			ExpiresAt: jwt.NewNumericDate(expiresAt),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := token.SignedString(tm.secret)
	return signed, expiresAt, err
}

func (tm *TokenManager) ParseStaffToken(raw string) (*StaffClaims, error) {
	claims := &StaffClaims{}
	token, err := jwt.ParseWithClaims(raw, claims, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method")
		}
		return tm.secret, nil
	})
	if err != nil || !token.Valid || claims.TokenType != "staff" {
		return nil, domain.ErrUnauthorized
	}
	return claims, nil
}

func (tm *TokenManager) ParseCustomerToken(raw string) (*CustomerClaims, error) {
	claims := &CustomerClaims{}
	token, err := jwt.ParseWithClaims(raw, claims, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method")
		}
		return tm.secret, nil
	})
	if err != nil || !token.Valid || claims.TokenType != "customer" {
		return nil, domain.ErrUnauthorized
	}
	return claims, nil
}

func extractBearerToken(c *gin.Context) string {
	authHeader := strings.TrimSpace(c.GetHeader("Authorization"))
	if len(authHeader) < 7 || !strings.EqualFold(authHeader[:7], "Bearer ") {
		return ""
	}
	return strings.TrimSpace(authHeader[7:])
}

func RequireStaff(tm *TokenManager, users StaffLookup) gin.HandlerFunc {
	return func(c *gin.Context) {
		raw := extractBearerToken(c)
		if raw == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Sesi login diperlukan"})
			return
		}

		claims, err := tm.ParseStaffToken(raw)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Sesi login tidak valid atau telah berakhir"})
			return
		}

		user, err := users.GetByID(c.Request.Context(), claims.UserID)
		if err != nil || !user.IsActive {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Akun staff tidak aktif"})
			return
		}

		c.Set(ContextStaffUserKey, user)
		c.Next()
	}
}

func RequireRole(allowedRoles ...domain.Role) gin.HandlerFunc {
	allowed := make(map[domain.Role]bool, len(allowedRoles))
	for _, r := range allowedRoles {
		allowed[r] = true
	}

	return func(c *gin.Context) {
		user := GetStaffUser(c)
		if user == nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Sesi login diperlukan"})
			return
		}
		if !allowed[user.Role] {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "FORBIDDEN", "message": "Akses ditolak untuk peran Anda"})
			return
		}
		c.Next()
	}
}

func RequireCustomerOrder(tm *TokenManager) gin.HandlerFunc {
	return func(c *gin.Context) {
		raw := extractBearerToken(c)
		if raw == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Silakan verifikasi kode order dan 4 digit terakhir nomor WhatsApp terlebih dahulu"})
			return
		}

		claims, err := tm.ParseCustomerToken(raw)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "UNAUTHORIZED", "message": "Sesi tracking berakhir, silakan verifikasi ulang"})
			return
		}

		c.Set(ContextCustomerOrderID, claims.OrderID)
		c.Set(ContextCustomerOrderKey, claims.OrderCode)
		c.Next()
	}
}

func GetStaffUser(c *gin.Context) *domain.User {
	val, exists := c.Get(ContextStaffUserKey)
	if !exists {
		return nil
	}
	user, _ := val.(*domain.User)
	return user
}

func GetCustomerOrderContext(c *gin.Context) (orderID int64, orderCode string) {
	if id, ok := c.Get(ContextCustomerOrderID); ok {
		orderID, _ = id.(int64)
	}
	if code, ok := c.Get(ContextCustomerOrderKey); ok {
		orderCode, _ = code.(string)
	}
	return orderID, orderCode
}

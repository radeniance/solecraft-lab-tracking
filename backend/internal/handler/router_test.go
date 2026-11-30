package handler

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"solecraft-backend/internal/middleware"
)

func TestRouterRBACAndScopeGuards(t *testing.T) {
	gin.SetMode(gin.TestMode)

	tm := middleware.NewTokenManager("unit-test-secret-minimum-32-characters", time.Hour, time.Hour)
	r := BuildRouter(RouterDeps{
		AllowedOrigins:  []string{"http://localhost:5173"},
		TokenManager:    tm,
		AuthHandler:     &AuthHandler{},
		TrackingHandler: &TrackingHandler{tokens: tm},
		WorkshopHandler: &WorkshopHandler{},
		AdminHandler:    &AdminHandler{},
	})

	// 1. Health endpoint works
	reqHealth := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	reqHealth.Header.Set("Origin", "http://localhost:5173")
	recHealth := httptest.NewRecorder()
	r.ServeHTTP(recHealth, reqHealth)
	if recHealth.Code != http.StatusOK {
		t.Fatalf("expected 200 on health, got %d", recHealth.Code)
	}
	if got := recHealth.Header().Get("Access-Control-Allow-Origin"); got != "http://localhost:5173" {
		t.Fatalf("expected CORS allow header, got %q", got)
	}

	// 2. Untrusted CORS preflight blocked with 403
	reqBadCORS := httptest.NewRequest(http.MethodOptions, "/api/v1/admin/orders", nil)
	reqBadCORS.Header.Set("Origin", "https://malicious.example.com")
	recBadCORS := httptest.NewRecorder()
	r.ServeHTTP(recBadCORS, reqBadCORS)
	if recBadCORS.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for disallowed origin preflight, got %d", recBadCORS.Code)
	}

	// 3. Unauthenticated admin access blocked with 401
	reqAdmin := httptest.NewRequest(http.MethodGet, "/api/v1/admin/orders", nil)
	recAdmin := httptest.NewRecorder()
	r.ServeHTTP(recAdmin, reqAdmin)
	if recAdmin.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 on unauthenticated admin route, got %d", recAdmin.Code)
	}

	// 4. Customer token scoped to SC-084 cannot access SC-999
	custToken, _, err := tm.IssueCustomerToken(84, "SC-084")
	if err != nil {
		t.Fatalf("issue customer token: %v", err)
	}
	reqCrossOrder := httptest.NewRequest(http.MethodGet, "/api/v1/public/orders/SC-999", nil)
	reqCrossOrder.Header.Set("Authorization", "Bearer "+custToken)
	recCrossOrder := httptest.NewRecorder()
	r.ServeHTTP(recCrossOrder, reqCrossOrder)
	if recCrossOrder.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when customer token accesses another order, got %d", recCrossOrder.Code)
	}
}

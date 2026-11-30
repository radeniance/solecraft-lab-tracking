package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"solecraft-backend/internal/domain"
	"solecraft-backend/internal/middleware"
	"solecraft-backend/internal/repository"
)

type RouterDeps struct {
	AllowedOrigins  []string
	TokenManager    *middleware.TokenManager
	UserRepo        *repository.UserRepository
	AuthHandler     *AuthHandler
	TrackingHandler *TrackingHandler
	WorkshopHandler *WorkshopHandler
	AdminHandler    *AdminHandler
	LocalUploadDir  string
}

func BuildRouter(deps RouterDeps) *gin.Engine {
	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery())
	r.Use(middleware.StrictCORS(deps.AllowedOrigins))
	r.MaxMultipartMemory = 2 << 20 // 2 MB multipart buffer ceiling

	if deps.LocalUploadDir != "" {
		r.Static("/uploads", deps.LocalUploadDir)
	}

	v1 := r.Group("/api/v1")
	{
		v1.GET("/health", func(c *gin.Context) {
			c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "solecraft-lab-api"})
		})

		// Public Customer Tracking & Approval Routes
		pub := v1.Group("/public")
		{
			pub.POST("/orders/verify", deps.TrackingHandler.VerifyOrder)

			scoped := pub.Group("")
			scoped.Use(middleware.RequireCustomerOrder(deps.TokenManager))
			{
				scoped.GET("/orders/:orderCode", deps.TrackingHandler.GetOrder)
				scoped.POST("/items/:itemId/approve", deps.TrackingHandler.ApproveItem)
				scoped.POST("/items/:itemId/request-revision", deps.TrackingHandler.RequestRevision)
			}
		}

		// Staff Authentication Routes
		auth := v1.Group("/auth")
		{
			auth.POST("/login", deps.AuthHandler.Login)
			auth.GET("/me", middleware.RequireStaff(deps.TokenManager, deps.UserRepo), deps.AuthHandler.Me)
		}

		// Workshop Routes (Accessible by both TECHNICIAN and ADMIN)
		staff := v1.Group("/staff")
		staff.Use(
			middleware.RequireStaff(deps.TokenManager, deps.UserRepo),
			middleware.RequireRole(domain.RoleTechnician, domain.RoleAdmin),
		)
		{
			staff.GET("/items", deps.WorkshopHandler.ListItems)
			staff.GET("/items/:itemId", deps.WorkshopHandler.GetItem)
			staff.POST("/items/:itemId/advance", deps.WorkshopHandler.AdvanceStage)
			staff.POST("/items/:itemId/reupload-sketch", deps.WorkshopHandler.ReuploadSketch)
			staff.POST("/items/:itemId/photos", deps.WorkshopHandler.UploadPhoto)
			staff.PUT("/items/:itemId/photos/:photoId", deps.WorkshopHandler.ReplacePhoto)
			staff.DELETE("/items/:itemId/photos/:photoId", deps.WorkshopHandler.DeletePhoto)
		}

		// Admin Exclusive Routes (403 Forbidden for TECHNICIAN)
		admin := v1.Group("/admin")
		admin.Use(
			middleware.RequireStaff(deps.TokenManager, deps.UserRepo),
			middleware.RequireRole(domain.RoleAdmin),
		)
		{
			admin.GET("/orders", deps.AdminHandler.ListOrders)
			admin.GET("/orders/:orderId", deps.AdminHandler.GetOrder)
			admin.POST("/orders", deps.AdminHandler.CreateOrder)
			admin.PATCH("/orders/:orderId", deps.AdminHandler.UpdateOrder)
			admin.POST("/orders/:orderId/pickup-all", deps.AdminHandler.PickupAllOrderItems)

			admin.PATCH("/items/:itemId", deps.AdminHandler.UpdateOrderItem)
			admin.POST("/items/:itemId/pickup", deps.AdminHandler.PickupItem)
			admin.POST("/items/:itemId/revert", deps.AdminHandler.RevertItemStage)

			admin.POST("/wa-notifications/ack", deps.AdminHandler.AckWANotification)

			admin.GET("/users", deps.AdminHandler.ListUsers)
			admin.POST("/users", deps.AdminHandler.CreateUser)
			admin.PATCH("/users/:userId", deps.AdminHandler.UpdateUser)

			admin.GET("/settings/order-sequence", deps.AdminHandler.GetOrderSequence)
			admin.POST("/settings/order-sequence", deps.AdminHandler.SetOrderSequence)
		}
	}

	return r
}

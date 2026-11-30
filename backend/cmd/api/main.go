package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"

	"solecraft-backend/internal/config"
	"solecraft-backend/internal/database"
	"solecraft-backend/internal/handler"
	"solecraft-backend/internal/middleware"
	"solecraft-backend/internal/repository"
	"solecraft-backend/internal/storage"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("configuration error: %v", err)
	}

	if cfg.AppEnv == "production" {
		gin.SetMode(gin.ReleaseMode)
	}

	pool, err := database.NewPool(ctx, cfg.DatabaseURL, cfg.DBQueryExecMode)
	if err != nil {
		log.Fatalf("database connection failed: %v", err)
	}
	defer pool.Close()

	migrationPath := filepath.Join("migrations", "001_init_schema.sql")
	if err := database.ApplyMigrationFile(ctx, pool, migrationPath); err != nil {
		log.Fatalf("schema migration failed: %v", err)
	}

	var storageProvider storage.Provider
	localStaticDir := ""
	if cfg.StorageDriver == "r2" {
		storageProvider, err = storage.NewR2Provider(
			ctx,
			cfg.R2AccountID,
			cfg.R2AccessKeyID,
			cfg.R2SecretAccessKey,
			cfg.R2BucketName,
			cfg.R2PublicBaseURL,
		)
		if err != nil {
			log.Fatalf("cloudflare r2 initialization failed: %v", err)
		}
		log.Printf("object storage initialized: cloudflare r2 (%s)", cfg.R2BucketName)
	} else {
		storageProvider, err = storage.NewLocalProvider(cfg.LocalUploadDir, cfg.PublicBaseURL)
		if err != nil {
			log.Fatalf("local storage initialization failed: %v", err)
		}
		localStaticDir = cfg.LocalUploadDir
		log.Printf("object storage initialized: local disk (%s)", cfg.LocalUploadDir)
	}

	userRepo := repository.NewUserRepository(pool)
	orderRepo := repository.NewOrderRepository(pool)
	tokenMgr := middleware.NewTokenManager(cfg.JWTSecret, cfg.StaffJWTTTL, cfg.CustomerJWTTTL)

	loginLimiter := middleware.NewFailureRateLimiter(ctx, 10, 15*time.Minute)
	verifyPairLimiter := middleware.NewFailureRateLimiter(ctx, 5, 15*time.Minute)
	verifyIPLimiter := middleware.NewFailureRateLimiter(ctx, 15, 15*time.Minute)

	router := handler.BuildRouter(handler.RouterDeps{
		AllowedOrigins:  cfg.CORSAllowedOrigins,
		TokenManager:    tokenMgr,
		UserRepo:        userRepo,
		AuthHandler:     handler.NewAuthHandler(userRepo, tokenMgr, loginLimiter),
		TrackingHandler: handler.NewTrackingHandler(orderRepo, tokenMgr, verifyPairLimiter, verifyIPLimiter),
		WorkshopHandler: handler.NewWorkshopHandler(orderRepo, storageProvider),
		AdminHandler:    handler.NewAdminHandler(orderRepo, userRepo),
		LocalUploadDir:  localStaticDir,
	})

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("SoleCraft Lab API listening on http://localhost:%s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("http server error: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("shutting down server...")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("server forced to shutdown: %v", err)
	}
}

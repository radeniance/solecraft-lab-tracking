package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/joho/godotenv"
)

type Config struct {
	AppEnv             string
	Port               string
	PublicBaseURL      string
	CORSAllowedOrigins []string
	DatabaseURL        string
	DBQueryExecMode    string
	JWTSecret          string
	StaffJWTTTL        time.Duration
	CustomerJWTTTL     time.Duration
	StorageDriver      string
	LocalUploadDir     string
	R2AccountID        string
	R2AccessKeyID      string
	R2SecretAccessKey  string
	R2BucketName       string
	R2PublicBaseURL    string
}

func Load() (*Config, error) {
	// Load .env if present in local dev; ignore error in production containers
	_ = godotenv.Load()

	cfg := &Config{
		AppEnv:            getEnv("APP_ENV", "development"),
		Port:              getEnv("PORT", "8080"),
		PublicBaseURL:     strings.TrimRight(getEnv("PUBLIC_BASE_URL", "http://localhost:8080"), "/"),
		DatabaseURL:       os.Getenv("DATABASE_URL"),
		DBQueryExecMode:   strings.ToLower(getEnv("DB_QUERY_EXEC_MODE", "cache_describe")),
		JWTSecret:         os.Getenv("JWT_SECRET"),
		StaffJWTTTL:       time.Duration(getEnvInt("STAFF_JWT_TTL_HOURS", 168)) * time.Hour,
		CustomerJWTTTL:    time.Duration(getEnvInt("CUSTOMER_JWT_TTL_HOURS", 2)) * time.Hour,
		StorageDriver:     strings.ToLower(getEnv("STORAGE_DRIVER", "local")),
		LocalUploadDir:    getEnv("LOCAL_UPLOAD_DIR", "./uploads"),
		R2AccountID:       os.Getenv("R2_ACCOUNT_ID"),
		R2AccessKeyID:     os.Getenv("R2_ACCESS_KEY_ID"),
		R2SecretAccessKey: os.Getenv("R2_SECRET_ACCESS_KEY"),
		R2BucketName:      os.Getenv("R2_BUCKET_NAME"),
		R2PublicBaseURL:   strings.TrimRight(os.Getenv("R2_PUBLIC_BASE_URL"), "/"),
	}

	rawOrigins := getEnv("CORS_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
	for _, origin := range strings.Split(rawOrigins, ",") {
		trimmed := strings.TrimSpace(origin)
		if trimmed != "" {
			cfg.CORSAllowedOrigins = append(cfg.CORSAllowedOrigins, trimmed)
		}
	}

	if cfg.DatabaseURL == "" {
		return nil, fmt.Errorf("DATABASE_URL is required")
	}
	if len(cfg.JWTSecret) < 16 {
		return nil, fmt.Errorf("JWT_SECRET must be at least 16 characters")
	}
	if cfg.StorageDriver == "r2" {
		if cfg.R2AccountID == "" || cfg.R2AccessKeyID == "" || cfg.R2SecretAccessKey == "" || cfg.R2BucketName == "" || cfg.R2PublicBaseURL == "" {
			return nil, fmt.Errorf("R2_* variables are all required when STORAGE_DRIVER=r2")
		}
	}

	return cfg, nil
}

func getEnv(key, fallback string) string {
	if val := strings.TrimSpace(os.Getenv(key)); val != "" {
		return val
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	val := strings.TrimSpace(os.Getenv(key))
	if val == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(val)
	if err != nil || parsed <= 0 {
		return fallback
	}
	return parsed
}

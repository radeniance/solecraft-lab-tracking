package storage

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"time"

	"solecraft-backend/internal/domain"
)

const MaxPhotoUploadBytes = 1 << 20 // 1 MB hard ceiling

type UploadedObject struct {
	StorageKey string
	PublicURL  string
	MimeType   string
	SizeBytes  int
}

type Provider interface {
	Upload(ctx context.Context, key string, contentType string, data []byte) (string, error)
	Delete(ctx context.Context, key string) error
}

var allowedMimeToExt = map[string]string{
	"image/webp": "webp",
	"image/jpeg": "jpg",
	"image/png":  "png",
}

// ValidateAndReadPhoto enforces the 1MB size cap and inspects file magic bytes (not client headers).
func ValidateAndReadPhoto(fileHeader *multipart.FileHeader) (data []byte, mimeType string, ext string, err error) {
	if fileHeader == nil {
		return nil, "", "", domain.ErrPhotoRequired
	}
	if fileHeader.Size > MaxPhotoUploadBytes {
		return nil, "", "", fmt.Errorf("%w: file exceeds 1MB limit", domain.ErrInvalidInput)
	}

	file, err := fileHeader.Open()
	if err != nil {
		return nil, "", "", fmt.Errorf("open uploaded file: %w", err)
	}
	defer file.Close()

	limited := io.LimitReader(file, MaxPhotoUploadBytes+1)
	raw, err := io.ReadAll(limited)
	if err != nil {
		return nil, "", "", fmt.Errorf("read uploaded file: %w", err)
	}
	if len(raw) == 0 {
		return nil, "", "", domain.ErrPhotoRequired
	}
	if len(raw) > MaxPhotoUploadBytes {
		return nil, "", "", fmt.Errorf("%w: file exceeds 1MB limit", domain.ErrInvalidInput)
	}

	detectedMime := http.DetectContentType(raw)
	ext, ok := allowedMimeToExt[detectedMime]
	if !ok {
		return nil, "", "", fmt.Errorf("%w: unsupported image format %s (allowed: webp, jpeg, png)", domain.ErrInvalidInput, detectedMime)
	}

	return raw, detectedMime, ext, nil
}

// BuildObjectKey produces deterministic object paths:
// orders/{order_code}/{item_id}/{stage}-{timestamp}-{short_id}.{ext}
func BuildObjectKey(orderCode string, itemID int64, stage domain.Stage, ext string) string {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	shortID := hex.EncodeToString(b)
	ts := time.Now().UTC().Format("20060102T150405Z")
	return fmt.Sprintf("orders/%s/%d/%s-%s-%s.%s", orderCode, itemID, stage, ts, shortID, ext)
}

func UploadValidatedPhoto(ctx context.Context, provider Provider, orderCode string, itemID int64, stage domain.Stage, fileHeader *multipart.FileHeader) (*UploadedObject, error) {
	data, mimeType, ext, err := ValidateAndReadPhoto(fileHeader)
	if err != nil {
		return nil, err
	}
	key := BuildObjectKey(orderCode, itemID, stage, ext)
	publicURL, err := provider.Upload(ctx, key, mimeType, data)
	if err != nil {
		return nil, err
	}
	return &UploadedObject{
		StorageKey: key,
		PublicURL:  publicURL,
		MimeType:   mimeType,
		SizeBytes:  bytes.NewReader(data).Len(),
	}, nil
}

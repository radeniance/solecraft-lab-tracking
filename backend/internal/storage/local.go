package storage

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

type LocalProvider struct {
	baseDir       string
	publicBaseURL string
}

func NewLocalProvider(baseDir string, publicBaseURL string) (*LocalProvider, error) {
	if err := os.MkdirAll(baseDir, 0o755); err != nil {
		return nil, fmt.Errorf("create local upload dir: %w", err)
	}
	return &LocalProvider{
		baseDir:       baseDir,
		publicBaseURL: strings.TrimRight(publicBaseURL, "/"),
	}, nil
}

func (p *LocalProvider) Upload(_ context.Context, key string, _ string, data []byte) (string, error) {
	fullPath := filepath.Join(p.baseDir, filepath.FromSlash(key))
	if err := os.MkdirAll(filepath.Dir(fullPath), 0o755); err != nil {
		return "", fmt.Errorf("mkdir local object path: %w", err)
	}
	if err := os.WriteFile(fullPath, data, 0o644); err != nil {
		return "", fmt.Errorf("write local object: %w", err)
	}
	return fmt.Sprintf("%s/uploads/%s", p.publicBaseURL, key), nil
}

func (p *LocalProvider) Delete(_ context.Context, key string) error {
	if strings.TrimSpace(key) == "" {
		return nil
	}
	fullPath := filepath.Join(p.baseDir, filepath.FromSlash(key))
	if err := os.Remove(fullPath); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("delete local object: %w", err)
	}
	return nil
}

package middleware

import (
	"context"
	"testing"
	"time"
)

func TestFailureRateLimiter(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	rl := NewFailureRateLimiter(ctx, 5, 15*time.Minute)
	key := "127.0.0.1:SC-084"

	for i := 0; i < 5; i++ {
		allowed, _ := rl.Allow(key)
		if !allowed {
			t.Fatalf("expected attempt %d to be allowed", i+1)
		}
		rl.RecordFailure(key)
	}

	allowed, retryAfter := rl.Allow(key)
	if allowed {
		t.Fatalf("expected 6th attempt to be blocked")
	}
	if retryAfter <= 0 {
		t.Fatalf("expected positive retryAfter duration, got %v", retryAfter)
	}

	// Reset clears lockout
	rl.Reset(key)
	allowed, _ = rl.Allow(key)
	if !allowed {
		t.Fatalf("expected key to be allowed after Reset")
	}
}

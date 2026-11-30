package middleware

import (
	"context"
	"sync"
	"time"
)

// FailureRateLimiter tracks failed attempts inside a sliding time window per key.
type FailureRateLimiter struct {
	mu          sync.Mutex
	maxFailures int
	window      time.Duration
	entries     map[string][]time.Time
}

func NewFailureRateLimiter(ctx context.Context, maxFailures int, window time.Duration) *FailureRateLimiter {
	rl := &FailureRateLimiter{
		maxFailures: maxFailures,
		window:      window,
		entries:     make(map[string][]time.Time),
	}

	go rl.cleanupLoop(ctx)
	return rl
}

func (rl *FailureRateLimiter) Allow(key string) (bool, time.Duration) {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	valid := rl.pruneLocked(key, now)
	if len(valid) >= rl.maxFailures {
		oldest := valid[0]
		retryAfter := rl.window - now.Sub(oldest)
		if retryAfter < time.Second {
			retryAfter = time.Second
		}
		return false, retryAfter
	}
	return true, 0
}

func (rl *FailureRateLimiter) RecordFailure(key string) {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	valid := rl.pruneLocked(key, now)
	rl.entries[key] = append(valid, now)
}

func (rl *FailureRateLimiter) Reset(key string) {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	delete(rl.entries, key)
}

func (rl *FailureRateLimiter) pruneLocked(key string, now time.Time) []time.Time {
	timestamps := rl.entries[key]
	if len(timestamps) == 0 {
		return nil
	}
	cutoff := now.Add(-rl.window)
	idx := 0
	for idx < len(timestamps) && timestamps[idx].Before(cutoff) {
		idx++
	}
	if idx == len(timestamps) {
		delete(rl.entries, key)
		return nil
	}
	pruned := timestamps[idx:]
	rl.entries[key] = pruned
	return pruned
}

func (rl *FailureRateLimiter) cleanupLoop(ctx context.Context) {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			rl.mu.Lock()
			now := time.Now()
			for key := range rl.entries {
				rl.pruneLocked(key, now)
			}
			rl.mu.Unlock()
		}
	}
}

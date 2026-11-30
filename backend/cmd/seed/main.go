package main

import (
	"context"
	"errors"
	"log"
	"path/filepath"

	"golang.org/x/crypto/bcrypt"

	"solecraft-backend/internal/config"
	"solecraft-backend/internal/database"
	"solecraft-backend/internal/domain"
	"solecraft-backend/internal/repository"
)

func main() {
	ctx := context.Background()

	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("config error: %v", err)
	}

	pool, err := database.NewPool(ctx, cfg.DatabaseURL, cfg.DBQueryExecMode)
	if err != nil {
		log.Fatalf("db connection error: %v", err)
	}
	defer pool.Close()

	if err := database.ApplyMigrationFile(ctx, pool, filepath.Join("migrations", "001_init_schema.sql")); err != nil {
		log.Fatalf("migration error: %v", err)
	}

	userRepo := repository.NewUserRepository(pool)
	orderRepo := repository.NewOrderRepository(pool)

	seedAccounts := []struct {
		Username string
		FullName string
		Password string
		Role     domain.Role
	}{
		{"admin", "Bram (Owner Admin)", "solecraft123", domain.RoleAdmin},
		{"tech1", "Kang Raka (Teknisi Custom)", "bengkel123", domain.RoleTechnician},
		{"tech2", "Kang Dika (Teknisi Clean)", "bengkel123", domain.RoleTechnician},
	}

	var adminID int64
	for _, acc := range seedAccounts {
		existing, err := userRepo.GetByUsername(ctx, acc.Username)
		if err == nil && existing != nil {
			log.Printf("staff account %q already exists (role=%s)", acc.Username, existing.Role)
			if existing.Role == domain.RoleAdmin && adminID == 0 {
				adminID = existing.ID
			}
			continue
		}
		if !errors.Is(err, domain.ErrNotFound) {
			log.Fatalf("check user %q: %v", acc.Username, err)
		}

		hash, err := bcrypt.GenerateFromPassword([]byte(acc.Password), bcrypt.DefaultCost)
		if err != nil {
			log.Fatalf("hash password: %v", err)
		}
		created, err := userRepo.Create(ctx, acc.Username, acc.FullName, string(hash), acc.Role)
		if err != nil {
			log.Fatalf("seed user %q: %v", acc.Username, err)
		}
		log.Printf("created staff account %q (role=%s)", created.Username, created.Role)
		if created.Role == domain.RoleAdmin && adminID == 0 {
			adminID = created.ID
		}
	}

	// Set initial sequence floor to SC-084 if sequence is still at 1
	nextNum, err := orderRepo.GetOrderSequenceState(ctx)
	if err != nil {
		log.Fatalf("read sequence: %v", err)
	}
	if nextNum <= 1 {
		if _, err := orderRepo.SetOrderSequenceFloor(ctx, 84); err != nil {
			log.Fatalf("set sequence floor: %v", err)
		}
		log.Println("initialized order_code_seq floor to SC-084")
	}

	// Seed one sample multi-shoe order if database has zero orders
	existingOrders, err := orderRepo.ListOrders(ctx, repository.OrderListFilter{Limit: 1})
	if err != nil {
		log.Fatalf("check existing orders: %v", err)
	}
	if len(existingOrders) == 0 && adminID > 0 {
		sampleOrder, err := orderRepo.CreateOrderWithItems(
			ctx,
			"Reza Pratama",
			"6281298765432",
			"5432",
			adminID,
			[]repository.CreateOrderItemInput{
				{
					ShoeBrandModel:   "Nike Air Force 1 Low",
					ShoeSize:         "42",
					InitialColor:     "Triple White",
					Services:         []string{"DEEP_CLEAN", "CUSTOM_PAINTING"},
					SpecialNotes:     "Swoosh dicat biru navy matte, midsole jangan kena cat",
					WorkflowType:     domain.WorkflowCustom,
					RequiresApproval: true,
					ApprovalStatus:   domain.ApprovalPendingStage,
				},
				{
					ShoeBrandModel:   "New Balance 550",
					ShoeSize:         "41.5",
					InitialColor:     "White Grey",
					Services:         []string{"DEEP_CLEAN", "UNYELLOWING"},
					SpecialNotes:     "Noda kopi di toebox kiri",
					WorkflowType:     domain.WorkflowRegular,
					RequiresApproval: false,
					ApprovalStatus:   domain.ApprovalNotRequired,
				},
			},
		)
		if err != nil {
			log.Fatalf("seed sample order: %v", err)
		}
		log.Printf("seeded sample multi-shoe order %s (verify with last4: 5432)", sampleOrder.OrderCode)
	}

	log.Println("seed complete!")
}

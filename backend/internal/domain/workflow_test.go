package domain

import (
	"errors"
	"testing"
)

func TestValidateAndClassifyServices(t *testing.T) {
	tests := []struct {
		name           string
		input          []string
		wantWorkflow   WorkflowType
		wantReqApprove bool
		wantApproval   ApprovalStatus
		wantErr        error
	}{
		{
			name:           "regular deep clean only",
			input:          []string{"DEEP_CLEAN"},
			wantWorkflow:   WorkflowRegular,
			wantReqApprove: false,
			wantApproval:   ApprovalNotRequired,
		},
		{
			name:           "regular combined services",
			input:          []string{"DEEP_CLEAN", "UNYELLOWING", "REGLUE_STITCH"},
			wantWorkflow:   WorkflowRegular,
			wantReqApprove: false,
			wantApproval:   ApprovalNotRequired,
		},
		{
			name:           "mixed regular and repaint routes to custom",
			input:          []string{"DEEP_CLEAN", "REPAINT"},
			wantWorkflow:   WorkflowCustom,
			wantReqApprove: true,
			wantApproval:   ApprovalPendingStage,
		},
		{
			name:           "custom painting routes to custom",
			input:          []string{"custom_painting", "CUSTOM_PAINTING"},
			wantWorkflow:   WorkflowCustom,
			wantReqApprove: true,
			wantApproval:   ApprovalPendingStage,
		},
		{
			name:    "empty list rejected",
			input:   []string{},
			wantErr: ErrInvalidService,
		},
		{
			name:    "unknown service rejected",
			input:   []string{"UNKNOWN_TREATMENT"},
			wantErr: ErrInvalidService,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, wf, reqApp, appStatus, err := ValidateAndClassifyServices(tc.input)
			if tc.wantErr != nil {
				if !errors.Is(err, tc.wantErr) {
					t.Fatalf("expected error %v, got %v", tc.wantErr, err)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if wf != tc.wantWorkflow || reqApp != tc.wantReqApprove || appStatus != tc.wantApproval {
				t.Fatalf("got (%s, %v, %s), want (%s, %v, %s)", wf, reqApp, appStatus, tc.wantWorkflow, tc.wantReqApprove, tc.wantApproval)
			}
		})
	}
}

func TestFormatOrderCodeNoTruncation(t *testing.T) {
	cases := map[int64]string{
		1:     "SC-001",
		84:    "SC-084",
		999:   "SC-999",
		1000:  "SC-1000",
		12345: "SC-12345",
	}
	for seq, want := range cases {
		if got := FormatOrderCode(seq); got != want {
			t.Errorf("FormatOrderCode(%d) = %s, want %s", seq, got, want)
		}
	}
}

func TestNormalizeIndonesianPhone(t *testing.T) {
	phone, last4, err := NormalizeIndonesianPhone("0812-3456-7890")
	if err != nil || phone != "6281234567890" || last4 != "7890" {
		t.Fatalf("got (%s, %s, %v), want (6281234567890, 7890, nil)", phone, last4, err)
	}

	phone2, last4_2, err2 := NormalizeIndonesianPhone("+62 813 9988 1122")
	if err2 != nil || phone2 != "6281399881122" || last4_2 != "1122" {
		t.Fatalf("got (%s, %s, %v), want (6281399881122, 1122, nil)", phone2, last4_2, err2)
	}

	if _, _, err := NormalizeIndonesianPhone("12345"); !errors.Is(err, ErrInvalidPhone) {
		t.Fatalf("expected ErrInvalidPhone, got %v", err)
	}
}

func TestRegularWorkflowFSMAndRBAC(t *testing.T) {
	item := OrderItem{
		WorkflowType:   WorkflowRegular,
		CurrentStage:   StageReceived,
		ApprovalStatus: ApprovalNotRequired,
		OrderStatus:    OrderStatusActive,
	}

	// Cannot skip stage
	if err := ValidateStageTransition(item, StageDryingQC, RoleTechnician, false); !errors.Is(err, ErrInvalidTransition) {
		t.Fatalf("expected ErrInvalidTransition on skip, got %v", err)
	}

	// Valid progression up to READY_FOR_PICKUP
	if err := ValidateStageTransition(item, StageDeepClean, RoleTechnician, false); err != nil {
		t.Fatalf("unexpected err: %v", err)
	}
	item.CurrentStage = StageDeepClean
	if err := ValidateStageTransition(item, StageDryingQC, RoleTechnician, false); err != nil {
		t.Fatalf("unexpected err: %v", err)
	}
	item.CurrentStage = StageDryingQC
	if err := ValidateStageTransition(item, StageReadyForPickup, RoleTechnician, false); err != nil {
		t.Fatalf("unexpected err: %v", err)
	}
	item.CurrentStage = StageReadyForPickup

	// Technician CANNOT mark PICKED_UP
	if err := ValidateStageTransition(item, StagePickedUp, RoleTechnician, false); !errors.Is(err, ErrForbiddenRole) {
		t.Fatalf("expected ErrForbiddenRole for technician pickup, got %v", err)
	}
	// Admin CAN mark PICKED_UP
	if err := ValidateStageTransition(item, StagePickedUp, RoleAdmin, false); err != nil {
		t.Fatalf("expected admin pickup to succeed, got %v", err)
	}
}

func TestCustomApprovalGateAndRevisionCap(t *testing.T) {
	item := OrderItem{
		WorkflowType:     WorkflowCustom,
		RequiresApproval: true,
		CurrentStage:     StageDeepClean,
		ApprovalStatus:   ApprovalPendingStage,
		RevisionCount:    0,
		OrderStatus:      OrderStatusActive,
	}

	// Entering SKETCH_BASECOAT without photo must fail
	if err := ValidateStageTransition(item, StageSketchBasecoat, RoleTechnician, false); !errors.Is(err, ErrPhotoRequired) {
		t.Fatalf("expected ErrPhotoRequired, got %v", err)
	}

	// Entering SKETCH_BASECOAT with photo succeeds
	if err := ValidateStageTransition(item, StageSketchBasecoat, RoleTechnician, true); err != nil {
		t.Fatalf("expected sketch transition with photo to succeed, got %v", err)
	}
	item.CurrentStage = StageSketchBasecoat
	item.ApprovalStatus = ApprovalWaitingApproval

	// Hard state lock: Technician CANNOT advance to FINISHING before customer approves
	if err := ValidateStageTransition(item, StageFinishing, RoleTechnician, false); !errors.Is(err, ErrApprovalRequired) {
		t.Fatalf("expected ErrApprovalRequired, got %v", err)
	}

	// Revision without note must fail
	if err := ValidateCustomerRevision(item, "   "); !errors.Is(err, ErrRevisionNoteRequired) {
		t.Fatalf("expected ErrRevisionNoteRequired, got %v", err)
	}

	// Revision #1 succeeds
	if err := ValidateCustomerRevision(item, "Warna biru kurang gelap"); err != nil {
		t.Fatalf("expected revision 1 to succeed, got %v", err)
	}
	item.RevisionCount = 1
	item.ApprovalStatus = ApprovalRevisionRequested

	// Technician re-uploads photo -> back to WAITING_APPROVAL
	if err := ValidateSketchReupload(item, true); err != nil {
		t.Fatalf("expected sketch reupload to succeed, got %v", err)
	}
	item.ApprovalStatus = ApprovalWaitingApproval

	// Revision #2 succeeds
	if err := ValidateCustomerRevision(item, "Swoosh masih agak belang"); err != nil {
		t.Fatalf("expected revision 2 to succeed, got %v", err)
	}
	item.RevisionCount = 2
	item.ApprovalStatus = ApprovalWaitingApproval

	// Revision #3 must be rejected (2x cap)
	if err := ValidateCustomerRevision(item, "Mau ganti warna lagi"); !errors.Is(err, ErrRevisionLimitReached) {
		t.Fatalf("expected ErrRevisionLimitReached on 3rd revision, got %v", err)
	}

	// Approve still works at revision_count == 2
	already, err := ValidateCustomerApprove(item)
	if err != nil || already {
		t.Fatalf("expected first approve to succeed cleanly, got already=%v err=%v", already, err)
	}
	item.ApprovalStatus = ApprovalApproved

	// Repeat approve is idempotent
	already, err = ValidateCustomerApprove(item)
	if err != nil || !already {
		t.Fatalf("expected idempotent approve, got already=%v err=%v", already, err)
	}

	// Now FINISHING is unlocked
	if err := ValidateStageTransition(item, StageFinishing, RoleTechnician, false); err != nil {
		t.Fatalf("expected finishing to unlock after approval, got %v", err)
	}
}

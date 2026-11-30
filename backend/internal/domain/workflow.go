package domain

import (
	"fmt"
	"strings"
	"unicode"
)

var validServices = map[ServiceCode]bool{
	ServiceDeepClean:      true,
	ServiceUnyellowing:    true,
	ServiceReglueStitch:   true,
	ServiceRepaint:        true,
	ServiceCustomPainting: true,
}

var customServices = map[ServiceCode]bool{
	ServiceRepaint:        true,
	ServiceCustomPainting: true,
}

var regularSequence = []Stage{
	StageReceived,
	StageDeepClean,
	StageDryingQC,
	StageReadyForPickup,
	StagePickedUp,
}

var customSequence = []Stage{
	StageReceived,
	StageDeepClean,
	StageSketchBasecoat,
	StageFinishing,
	StageReadyForPickup,
	StagePickedUp,
}

// ValidateAndClassifyServices deduplicates and validates service codes,
// returning the routed workflow type, requires_approval flag, and initial approval_status.
func ValidateAndClassifyServices(rawServices []string) ([]string, WorkflowType, bool, ApprovalStatus, error) {
	if len(rawServices) == 0 {
		return nil, "", false, "", ErrInvalidService
	}

	seen := make(map[ServiceCode]bool, len(rawServices))
	cleaned := make([]string, 0, len(rawServices))
	isCustom := false

	for _, raw := range rawServices {
		code := ServiceCode(strings.ToUpper(strings.TrimSpace(raw)))
		if !validServices[code] {
			return nil, "", false, "", fmt.Errorf("%w: %s", ErrInvalidService, raw)
		}
		if seen[code] {
			continue
		}
		seen[code] = true
		cleaned = append(cleaned, string(code))
		if customServices[code] {
			isCustom = true
		}
	}

	if len(cleaned) == 0 {
		return nil, "", false, "", ErrInvalidService
	}

	if isCustom {
		return cleaned, WorkflowCustom, true, ApprovalPendingStage, nil
	}
	return cleaned, WorkflowRegular, false, ApprovalNotRequired, nil
}

// FormatOrderCode pads 1..999 as SC-001..SC-999 and expands naturally to SC-1000+.
func FormatOrderCode(seq int64) string {
	return fmt.Sprintf("SC-%03d", seq)
}

func NormalizeOrderCode(raw string) string {
	return strings.ToUpper(strings.TrimSpace(raw))
}

// NormalizeIndonesianPhone normalizes local formats (08..., +628..., 628...) to 628...
func NormalizeIndonesianPhone(raw string) (string, string, error) {
	var b strings.Builder
	for _, r := range raw {
		if unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	digits := b.String()
	if strings.HasPrefix(digits, "08") {
		digits = "62" + digits[1:]
	} else if strings.HasPrefix(digits, "8") {
		digits = "62" + digits
	}

	if !strings.HasPrefix(digits, "628") || len(digits) < 10 || len(digits) > 15 {
		return "", "", ErrInvalidPhone
	}
	return digits, digits[len(digits)-4:], nil
}

func StagesForWorkflow(workflow WorkflowType) []Stage {
	if workflow == WorkflowCustom {
		return customSequence
	}
	return regularSequence
}

func NextStage(workflow WorkflowType, current Stage) (Stage, bool) {
	seq := StagesForWorkflow(workflow)
	for i, s := range seq {
		if s == current && i+1 < len(seq) {
			return seq[i+1], true
		}
	}
	return "", false
}

func PrevStage(workflow WorkflowType, current Stage) (Stage, bool) {
	seq := StagesForWorkflow(workflow)
	for i, s := range seq {
		if s == current && i > 0 {
			return seq[i-1], true
		}
	}
	return "", false
}

// ValidateAdminStageRevert enforces admin-only 1-step correction rollback
// while protecting already-approved custom gates from accidental erasure.
func ValidateAdminStageRevert(item OrderItem, actorRole Role, reason string) (Stage, ApprovalStatus, error) {
	if actorRole != RoleAdmin {
		return "", "", ErrForbiddenRole
	}
	if item.OrderStatus == OrderStatusCancelled {
		return "", "", ErrOrderCancelled
	}
	if strings.TrimSpace(reason) == "" {
		return "", "", ErrRevertReasonRequired
	}

	prevStage, ok := PrevStage(item.WorkflowType, item.CurrentStage)
	if !ok {
		return "", "", fmt.Errorf("%w: item is already at initial stage %s", ErrInvalidTransition, item.CurrentStage)
	}

	nextApproval := item.ApprovalStatus
	if item.WorkflowType == WorkflowCustom && item.CurrentStage == StageSketchBasecoat {
		if item.ApprovalStatus == ApprovalApproved {
			return "", "", ErrPhotoImmutable
		}
		// Moving back to DEEP_CLEAN resets pending approval gate cleanly
		nextApproval = ApprovalPendingStage
	}

	return prevStage, nextApproval, nil
}

// IsPhotoImmutable returns true when a photo serves as locked legal/audit evidence
// of an approved custom paint basecoat.
func IsPhotoImmutable(item OrderItem, photo ItemPhoto) bool {
	return item.WorkflowType == WorkflowCustom &&
		photo.Stage == StageSketchBasecoat &&
		item.ApprovalStatus == ApprovalApproved
}

// ValidatePhotoDelete enforces immutability on approved basecoat photos and
// prevents leaving an active WAITING_APPROVAL gate with zero photos.
func ValidatePhotoDelete(item OrderItem, photo ItemPhoto, actorRole Role, stagePhotoCount int) error {
	if item.OrderStatus == OrderStatusCancelled {
		return ErrOrderCancelled
	}
	if item.CurrentStage == StagePickedUp && actorRole != RoleAdmin {
		return ErrForbiddenRole
	}
	if IsPhotoImmutable(item, photo) {
		return ErrPhotoImmutable
	}
	if item.WorkflowType == WorkflowCustom &&
		item.CurrentStage == StageSketchBasecoat &&
		photo.Stage == StageSketchBasecoat &&
		item.ApprovalStatus == ApprovalWaitingApproval &&
		stagePhotoCount <= 1 {
		return ErrCannotDeleteLastSketch
	}
	return nil
}

// ValidatePhotoReplace allows swapping an erroneous photo without leaving a 0-photo gap,
// while still locking already-approved basecoat evidence.
func ValidatePhotoReplace(item OrderItem, photo ItemPhoto, actorRole Role) error {
	if item.OrderStatus == OrderStatusCancelled {
		return ErrOrderCancelled
	}
	if item.CurrentStage == StagePickedUp && actorRole != RoleAdmin {
		return ErrForbiddenRole
	}
	if IsPhotoImmutable(item, photo) {
		return ErrPhotoImmutable
	}
	return nil
}

// ValidateStageTransition enforces the strict backend finite state machine and RBAC rules.
func ValidateStageTransition(item OrderItem, targetStage Stage, actorRole Role, hasPhoto bool) error {
	if item.OrderStatus == OrderStatusCancelled {
		return ErrOrderCancelled
	}

	expectedNext, ok := NextStage(item.WorkflowType, item.CurrentStage)
	if !ok || targetStage != expectedNext {
		return fmt.Errorf("%w: cannot move from %s to %s on %s workflow", ErrInvalidTransition, item.CurrentStage, targetStage, item.WorkflowType)
	}

	// Only Admin can mark a shoe as PICKED_UP
	if targetStage == StagePickedUp && actorRole != RoleAdmin {
		return ErrForbiddenRole
	}

	// Entering SKETCH_BASECOAT requires at least 1 progress photo
	if targetStage == StageSketchBasecoat && !hasPhoto {
		return ErrPhotoRequired
	}

	// Hard Approval Gate: SKETCH_BASECOAT -> FINISHING requires customer APPROVED status
	if item.WorkflowType == WorkflowCustom && item.CurrentStage == StageSketchBasecoat && targetStage == StageFinishing {
		if item.ApprovalStatus != ApprovalApproved {
			return ErrApprovalRequired
		}
	}

	return nil
}

// ValidateSketchReupload allows technician/admin to upload a revised sketch photo after customer revision request.
func ValidateSketchReupload(item OrderItem, hasPhoto bool) error {
	if item.OrderStatus == OrderStatusCancelled {
		return ErrOrderCancelled
	}
	if !hasPhoto {
		return ErrPhotoRequired
	}
	if item.WorkflowType != WorkflowCustom || item.CurrentStage != StageSketchBasecoat {
		return ErrInvalidTransition
	}
	if item.ApprovalStatus != ApprovalRevisionRequested {
		return ErrInvalidApprovalState
	}
	return nil
}

// ValidateCustomerApprove enforces atomic and idempotent customer approval at SKETCH_BASECOAT.
func ValidateCustomerApprove(item OrderItem) (alreadyApproved bool, err error) {
	if item.OrderStatus == OrderStatusCancelled {
		return false, ErrOrderCancelled
	}
	if item.WorkflowType != WorkflowCustom || item.CurrentStage != StageSketchBasecoat {
		return false, ErrInvalidApprovalState
	}
	if item.ApprovalStatus == ApprovalApproved {
		return true, nil
	}
	if item.ApprovalStatus != ApprovalWaitingApproval {
		return false, ErrInvalidApprovalState
	}
	return false, nil
}

// ValidateCustomerRevision enforces the strict max 2x revision cap and mandatory revision note.
func ValidateCustomerRevision(item OrderItem, note string) error {
	if item.OrderStatus == OrderStatusCancelled {
		return ErrOrderCancelled
	}
	if item.WorkflowType != WorkflowCustom || item.CurrentStage != StageSketchBasecoat {
		return ErrInvalidApprovalState
	}
	if item.ApprovalStatus != ApprovalWaitingApproval {
		return ErrInvalidApprovalState
	}
	if item.RevisionCount >= MaxRevisions {
		return ErrRevisionLimitReached
	}
	if strings.TrimSpace(note) == "" {
		return ErrRevisionNoteRequired
	}
	return nil
}

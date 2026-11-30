import type { ApprovalStatus, Stage, WorkflowType } from '../../types/domain';
import { STAGE_LABELS } from '../../lib/formatters';

export function WorkflowBadge({ workflow }: { workflow: WorkflowType }) {
  return (
    <span
      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
        workflow === 'CUSTOM'
          ? 'bg-accent/15 text-accent border-accent/40'
          : 'bg-workshop-elevated text-workshop-muted border-workshop-border'
      }`}
    >
      {workflow}
    </span>
  );
}

export function StageBadge({ stage }: { stage: Stage }) {
  const tone =
    stage === 'READY_FOR_PICKUP' || stage === 'PICKED_UP'
      ? 'bg-status-ready/15 text-status-ready border-status-ready/40'
      : stage === 'SKETCH_BASECOAT'
        ? 'bg-accent/15 text-accent border-accent/40'
        : 'bg-workshop-elevated text-workshop-text border-workshop-border';

  return (
    <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${tone}`}>
      {STAGE_LABELS[stage]}
    </span>
  );
}

export function ApprovalBadge({
  status,
  revisionCount = 0,
}: {
  status: ApprovalStatus;
  revisionCount?: number;
}) {
  if (status === 'NOT_REQUIRED' || status === 'PENDING_STAGE') return null;

  if (status === 'WAITING_APPROVAL') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold border bg-status-waiting/15 text-status-waiting border-status-waiting/40">
        Menunggu Approval
      </span>
    );
  }
  if (status === 'REVISION_REQUESTED') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold border bg-status-danger/15 text-status-danger border-status-danger/45">
        Minta Revisi ({revisionCount}/2)
      </span>
    );
  }
  if (status === 'APPROVED') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold border bg-status-ready/15 text-status-ready border-status-ready/40">
        Disetujui Customer
      </span>
    );
  }
  return null;
}

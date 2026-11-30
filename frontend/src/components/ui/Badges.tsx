import type { ApprovalStatus, ServiceCode, Stage, WorkflowType } from '../../types/domain';
import { getStageLabel } from '../../lib/formatters';

export function WorkflowBadge({ workflow }: { workflow: WorkflowType }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-[4px] font-mono text-[10px] font-bold uppercase tracking-[0.1em] border ${
        workflow === 'CUSTOM'
          ? 'bg-accent/12 text-accent border-accent/35'
          : 'bg-workshop-elevated text-workshop-muted border-workshop-border'
      }`}
    >
      {workflow}
    </span>
  );
}

export function StageBadge({
  stage,
  services,
}: {
  stage: Stage;
  services?: ServiceCode[];
}) {
  const dotColor =
    stage === 'READY_FOR_PICKUP' || stage === 'PICKED_UP'
      ? 'bg-status-ready'
      : stage === 'SKETCH_BASECOAT'
        ? 'bg-accent'
        : 'bg-workshop-muted';

  const textTone =
    stage === 'READY_FOR_PICKUP' || stage === 'PICKED_UP'
      ? 'text-status-ready border-status-ready/30 bg-status-ready/8'
      : stage === 'SKETCH_BASECOAT'
        ? 'text-accent border-accent/35 bg-accent/10'
        : 'text-workshop-text border-workshop-border bg-workshop-elevated';

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] font-mono text-[11px] font-semibold border ${textTone}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      {getStageLabel(stage, services)}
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
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] font-mono text-[11px] font-semibold border bg-status-waiting/10 text-status-waiting border-status-waiting/35">
        <span className="w-1.5 h-1.5 rounded-full bg-status-waiting" />
        MENUNGGU APPROVAL
      </span>
    );
  }
  if (status === 'REVISION_REQUESTED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] font-mono text-[11px] font-bold border bg-status-danger/12 text-status-danger border-status-danger/45">
        <span className="w-1.5 h-1.5 rounded-full bg-status-danger" />
        REVISI {revisionCount}/2
      </span>
    );
  }
  if (status === 'APPROVED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] font-mono text-[11px] font-semibold border bg-status-ready/10 text-status-ready border-status-ready/35">
        <span className="w-1.5 h-1.5 rounded-full bg-status-ready" />
        DISETUJUI
      </span>
    );
  }
  return null;
}

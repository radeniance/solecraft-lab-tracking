import { Check, Lock } from 'lucide-react';
import type { ApprovalStatus, ServiceCode, Stage, StageLog, WorkflowType } from '../../types/domain';
import {
  formatDateTimeID,
  getPrepStageSubtitle,
  getStageLabel,
  getWorkflowStages,
} from '../../lib/formatters';

interface StageStepperProps {
  workflowType: WorkflowType;
  currentStage: Stage;
  approvalStatus: ApprovalStatus;
  services?: ServiceCode[];
  stageLogs?: StageLog[];
  compact?: boolean;
}

export function StageStepper({
  workflowType,
  currentStage,
  approvalStatus,
  services,
  stageLogs = [],
  compact = false,
}: StageStepperProps) {
  const stages = getWorkflowStages(workflowType);
  const currentIdx = stages.indexOf(currentStage);
  const prepSubtitle = getPrepStageSubtitle(services);

  if (compact) {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.08em] uppercase">
          <span className="text-workshop-muted">
            TAHAP {Math.min(currentIdx + 1, stages.length)}/{stages.length}
          </span>
          <span
            className={
              currentStage === 'READY_FOR_PICKUP' || currentStage === 'PICKED_UP'
                ? 'text-status-ready font-semibold'
                : currentStage === 'SKETCH_BASECOAT' && approvalStatus === 'WAITING_APPROVAL'
                  ? 'text-status-waiting font-semibold'
                  : currentStage === 'SKETCH_BASECOAT' && approvalStatus === 'REVISION_REQUESTED'
                    ? 'text-status-danger font-semibold'
                    : 'text-workshop-text font-semibold'
            }
          >
            {getStageLabel(currentStage, services)}
          </span>
        </div>
        <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}>
          {stages.map((stage, idx) => {
            const isDone = idx < currentIdx || currentStage === 'PICKED_UP';
            const isActive = idx === currentIdx && currentStage !== 'PICKED_UP';
            const activeColor =
              stage === 'READY_FOR_PICKUP'
                ? 'bg-status-ready'
                : approvalStatus === 'REVISION_REQUESTED'
                  ? 'bg-status-danger'
                  : approvalStatus === 'WAITING_APPROVAL'
                    ? 'bg-status-waiting'
                    : 'bg-accent';

            return (
              <div
                key={stage}
                title={getStageLabel(stage, services)}
                className={`h-1.5 rounded-[2px] transition-colors ${
                  isDone ? 'bg-status-ready' : isActive ? activeColor : 'bg-workshop-border'
                }`}
              />
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <ol className="space-y-0">
      {stages.map((stage, idx) => {
        const isDone = idx < currentIdx || currentStage === 'PICKED_UP';
        const isActive = idx === currentIdx && currentStage !== 'PICKED_UP';
        const matchingLog = [...stageLogs]
          .reverse()
          .find((l) => l.to_stage === stage);

        const isGateLocked =
          workflowType === 'CUSTOM' &&
          stage === 'FINISHING' &&
          currentStage === 'SKETCH_BASECOAT' &&
          approvalStatus !== 'APPROVED';

        return (
          <li key={stage} className="flex items-start gap-3.5">
            <div className="flex flex-col items-center pt-0.5">
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center border text-[11px] font-mono font-bold ${
                  isDone
                    ? 'bg-status-ready/15 border-status-ready/50 text-status-ready'
                    : isActive
                      ? approvalStatus === 'WAITING_APPROVAL'
                        ? 'bg-status-waiting/15 border-status-waiting text-status-waiting'
                        : approvalStatus === 'REVISION_REQUESTED'
                          ? 'bg-status-danger/15 border-status-danger text-status-danger'
                          : 'bg-accent border-accent text-workshop-bg'
                      : 'bg-workshop-elevated border-workshop-border text-workshop-subtle'
                }`}
              >
                {isDone ? (
                  <Check className="w-3.5 h-3.5" />
                ) : isGateLocked ? (
                  <Lock className="w-3 h-3" />
                ) : isActive ? (
                  <span className="w-2 h-2 rounded-full bg-current" />
                ) : (
                  idx + 1
                )}
              </div>
              {idx < stages.length - 1 && (
                <div
                  className={`w-px h-7 my-1 ${
                    idx < currentIdx ? 'bg-status-ready/45' : 'bg-workshop-border'
                  }`}
                />
              )}
            </div>

            <div className="flex-1 pb-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-sm leading-snug ${
                    isActive
                      ? 'font-semibold text-workshop-text'
                      : isDone
                        ? 'font-medium text-workshop-text/90'
                        : 'font-normal text-workshop-subtle'
                  }`}
                >
                  {getStageLabel(stage, services)}
                </span>
                {stage === 'SKETCH_BASECOAT' && workflowType === 'CUSTOM' && (
                  <span className="font-mono text-[10px] tracking-[0.08em] uppercase text-status-waiting">
                    Approval Gate
                  </span>
                )}
                {isGateLocked && (
                  <span className="font-mono text-[10px] tracking-[0.08em] uppercase text-workshop-subtle">
                    Terkunci
                  </span>
                )}
              </div>

              {stage === 'DEEP_CLEAN' && prepSubtitle && (
                <p className="font-mono text-[11px] text-workshop-subtle mt-0.5">
                  Cakupan: {prepSubtitle}
                </p>
              )}

              {matchingLog && (
                <p className="text-xs text-workshop-muted mt-0.5">
                  {formatDateTimeID(matchingLog.created_at)}
                  {matchingLog.actor_name ? ` · ${matchingLog.actor_name}` : ''}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

import { Check, Clock, Lock } from 'lucide-react';
import type { ApprovalStatus, Stage, StageLog, WorkflowType } from '../../types/domain';
import { formatDateTimeID, getWorkflowStages, STAGE_LABELS } from '../../lib/formatters';

interface StageStepperProps {
  workflowType: WorkflowType;
  currentStage: Stage;
  approvalStatus: ApprovalStatus;
  stageLogs?: StageLog[];
  compact?: boolean;
}

export function StageStepper({
  workflowType,
  currentStage,
  approvalStatus,
  stageLogs = [],
  compact = false,
}: StageStepperProps) {
  const stages = getWorkflowStages(workflowType);
  const currentIdx = stages.indexOf(currentStage);

  if (compact) {
    return (
      <div className="flex items-center gap-1.5 w-full">
        {stages.map((stage, idx) => {
          const isDone = idx < currentIdx || currentStage === 'PICKED_UP';
          const isActive = idx === currentIdx && currentStage !== 'PICKED_UP';
          return (
            <div
              key={stage}
              title={STAGE_LABELS[stage]}
              className={`h-2 flex-1 rounded-full transition-all ${
                isDone
                  ? 'bg-status-ready'
                  : isActive
                  ? 'bg-accent'
                  : 'bg-workshop-border'
              }`}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-3">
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
          <div key={stage} className="flex items-start gap-3">
            <div className="flex flex-col items-center">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center border text-xs font-bold ${
                  isDone
                    ? 'bg-status-ready/20 border-status-ready text-status-ready'
                    : isActive
                    ? 'bg-accent border-accent text-white shadow-lg shadow-accent/30'
                    : 'bg-workshop-elevated border-workshop-border text-workshop-muted'
                }`}
              >
                {isDone ? (
                  <Check className="w-4 h-4" />
                ) : isGateLocked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : isActive ? (
                  <Clock className="w-3.5 h-3.5" />
                ) : (
                  idx + 1
                )}
              </div>
              {idx < stages.length - 1 && (
                <div
                  className={`w-0.5 h-6 mt-1 ${
                    idx < currentIdx ? 'bg-status-ready/60' : 'bg-workshop-border'
                  }`}
                />
              )}
            </div>

            <div className="flex-1 pb-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-sm font-semibold ${
                    isActive
                      ? 'text-accent'
                      : isDone
                      ? 'text-workshop-text'
                      : 'text-workshop-muted'
                  }`}
                >
                  {STAGE_LABELS[stage]}
                </span>
                {stage === 'SKETCH_BASECOAT' && workflowType === 'CUSTOM' && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full border border-workshop-border bg-workshop-elevated text-workshop-muted">
                    Approval Gate
                  </span>
                )}
              </div>
              {matchingLog && (
                <p className="text-xs text-workshop-muted mt-0.5">
                  {formatDateTimeID(matchingLog.created_at)}
                  {matchingLog.actor_name ? ` • ${matchingLog.actor_name}` : ''}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

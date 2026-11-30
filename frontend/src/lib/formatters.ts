import type { ItemPhoto, OrderItem, ServiceCode, Stage, WorkflowType } from '../types/domain';

export interface ServiceOption {
  code: ServiceCode;
  label: string;
  category: 'Regular' | 'Custom';
}

export const SERVICE_CATALOG: ServiceOption[] = [
  { code: 'DEEP_CLEAN', label: 'Deep Clean', category: 'Regular' },
  { code: 'UNYELLOWING', label: 'Unyellowing Midsole', category: 'Regular' },
  { code: 'REGLUE_STITCH', label: 'Reglue / Jahit Sol', category: 'Regular' },
  { code: 'REPAINT', label: 'Repaint', category: 'Custom' },
  { code: 'CUSTOM_PAINTING', label: 'Custom Painting', category: 'Custom' },
];

export const SERVICE_LABELS: Record<ServiceCode, string> = {
  DEEP_CLEAN: 'Deep Clean',
  UNYELLOWING: 'Unyellowing Midsole',
  REGLUE_STITCH: 'Reglue / Jahit Sol',
  REPAINT: 'Repaint',
  CUSTOM_PAINTING: 'Custom Painting',
};

export const STAGE_LABELS: Record<Stage, string> = {
  RECEIVED: 'Diterima',
  DEEP_CLEAN: 'Deep Clean',
  DRYING_QC: 'Pengeringan & QC',
  SKETCH_BASECOAT: 'Sketsa / Cat Dasar',
  FINISHING: 'Finishing',
  READY_FOR_PICKUP: 'Siap Ambil',
  PICKED_UP: 'Sudah Diambil',
};

const PREP_TREATMENT_SERVICES: ServiceCode[] = ['UNYELLOWING', 'REGLUE_STITCH'];
const PREP_STAGE_SERVICE_ORDER: ServiceCode[] = [
  'DEEP_CLEAN',
  'UNYELLOWING',
  'REGLUE_STITCH',
];

export function getPrepStageServices(services?: ServiceCode[]): ServiceCode[] {
  if (!services || services.length === 0) return [];
  return PREP_STAGE_SERVICE_ORDER.filter((code) => services.includes(code));
}

export function getStageLabel(stage: Stage, services?: ServiceCode[]): string {
  if (stage !== 'DEEP_CLEAN' || !services || services.length === 0) {
    return STAGE_LABELS[stage];
  }

  const hasDeepClean = services.includes('DEEP_CLEAN');
  const hasExtraTreatment = services.some((s) =>
    PREP_TREATMENT_SERVICES.includes(s)
  );

  if (hasDeepClean && hasExtraTreatment) {
    return 'Deep Clean & Treatment';
  }
  if (!hasDeepClean && hasExtraTreatment) {
    return 'Treatment & Perbaikan';
  }
  return STAGE_LABELS.DEEP_CLEAN;
}

export function getPrepStageSubtitle(services?: ServiceCode[]): string | null {
  const prep = getPrepStageServices(services);
  const hasExtraTreatment = prep.some((s) =>
    PREP_TREATMENT_SERVICES.includes(s)
  );
  if (!hasExtraTreatment) return null;
  return prep.map(getServiceLabel).join(' · ');
}

export const REGULAR_STAGES: Stage[] = [
  'RECEIVED',
  'DEEP_CLEAN',
  'DRYING_QC',
  'READY_FOR_PICKUP',
  'PICKED_UP',
];

export const CUSTOM_STAGES: Stage[] = [
  'RECEIVED',
  'DEEP_CLEAN',
  'SKETCH_BASECOAT',
  'FINISHING',
  'READY_FOR_PICKUP',
  'PICKED_UP',
];

export function getWorkflowStages(workflow: WorkflowType): Stage[] {
  return workflow === 'CUSTOM' ? CUSTOM_STAGES : REGULAR_STAGES;
}

export function getWorkflowFromServices(services: ServiceCode[]): WorkflowType {
  return services.some((s) => s === 'REPAINT' || s === 'CUSTOM_PAINTING')
    ? 'CUSTOM'
    : 'REGULAR';
}

export function getNextStage(workflow: WorkflowType, current: Stage): Stage | null {
  const seq = getWorkflowStages(workflow);
  const idx = seq.indexOf(current);
  if (idx === -1 || idx + 1 >= seq.length) {
    return null;
  }
  return seq[idx + 1];
}

export function getPrevStage(workflow: WorkflowType, current: Stage): Stage | null {
  const seq = getWorkflowStages(workflow);
  const idx = seq.indexOf(current);
  if (idx <= 0) {
    return null;
  }
  return seq[idx - 1];
}

export function isPhotoImmutable(item: OrderItem, photo: ItemPhoto): boolean {
  return (
    item.workflow_type === 'CUSTOM' &&
    photo.stage === 'SKETCH_BASECOAT' &&
    item.approval_status === 'APPROVED'
  );
}

export function isSoleWaitingSketchPhoto(item: OrderItem, photo: ItemPhoto): boolean {
  if (
    item.workflow_type !== 'CUSTOM' ||
    item.current_stage !== 'SKETCH_BASECOAT' ||
    photo.stage !== 'SKETCH_BASECOAT' ||
    item.approval_status !== 'WAITING_APPROVAL'
  ) {
    return false;
  }
  const count = (item.photos || []).filter((p) => p.stage === 'SKETCH_BASECOAT').length;
  return count <= 1;
}

export function getServiceLabel(code: string): string {
  return SERVICE_LABELS[code as ServiceCode] || code;
}

export function formatDateTimeID(iso?: string | null): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatRelativeTimeID(iso?: string | null): string {
  if (!iso) return '';
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} hari lalu`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

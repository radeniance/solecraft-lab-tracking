import { Camera, Loader2, Lock, Trash2, X } from 'lucide-react';
import type { ItemPhoto, ServiceCode } from '../../types/domain';
import { formatDateTimeID, getStageLabel } from '../../lib/formatters';
import { SafePhoto } from './SafePhoto';

interface PhotoLightboxProps {
  photo: ItemPhoto | null;
  shoeTitle?: string;
  services?: ServiceCode[];
  onClose: () => void;
  /** Optional staff management controls (never passed on public customer tracking) */
  staffControls?: {
    isImmutable: boolean;
    cannotDeleteLastSketch: boolean;
    busy?: boolean;
    onReplace: () => void;
    onDelete: () => void;
  };
}

export function PhotoLightbox({
  photo,
  shoeTitle,
  services,
  onClose,
  staffControls,
}: PhotoLightboxProps) {
  if (!photo) return null;

  const stageLabel = getStageLabel(photo.stage, services);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/94 backdrop-blur-sm flex flex-col items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-workshop-surface border border-workshop-border rounded-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-workshop-border">
          <div className="min-w-0 pr-3">
            <p className="font-display text-sm font-semibold text-workshop-text truncate">
              {shoeTitle || 'Foto Progres Bengkel'}
            </p>
            <p className="font-mono text-[11px] text-workshop-muted mt-0.5">
              <span className="text-accent uppercase">{stageLabel}</span> ·{' '}
              {formatDateTimeID(photo.created_at)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-10 w-10 rounded-md bg-workshop-elevated hover:bg-workshop-border flex items-center justify-center text-workshop-text cursor-pointer shrink-0"
            aria-label="Tutup foto"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-[#0B0B0B] flex items-center justify-center max-h-[68vh] overflow-auto">
          <SafePhoto
            src={photo.public_url}
            alt={stageLabel}
            variant="lightbox"
            className="max-h-[68vh] w-auto object-contain"
          />
        </div>

        {staffControls && (
          <div className="px-4 py-3 border-t border-workshop-border bg-workshop-surface">
            {staffControls.isImmutable ? (
              <div className="flex items-center gap-2 text-xs text-status-ready">
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  Foto bukti Sketsa / Cat Dasar ini sudah disetujui customer dan terkunci permanen.
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={staffControls.busy}
                    onClick={staffControls.onReplace}
                    className="h-10 px-3.5 rounded-[4px] bg-workshop-elevated hover:bg-workshop-border border border-workshop-border text-xs font-semibold text-workshop-text flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {staffControls.busy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5 text-accent" />
                    )}
                    <span>Ganti Foto</span>
                  </button>

                  {!staffControls.cannotDeleteLastSketch && (
                    <button
                      type="button"
                      disabled={staffControls.busy}
                      onClick={staffControls.onDelete}
                      className="h-10 px-3.5 rounded-[4px] bg-status-danger/12 hover:bg-status-danger/22 border border-status-danger/40 text-xs font-semibold text-status-danger flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Foto</span>
                    </button>
                  )}
                </div>

                {staffControls.cannotDeleteLastSketch && (
                  <p className="text-[11px] text-workshop-muted text-right">
                    Satu-satunya foto pada tahap approval tidak dapat dihapus kosong. Gunakan &ldquo;Ganti Foto&rdquo;.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

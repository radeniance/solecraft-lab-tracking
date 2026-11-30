import { X } from 'lucide-react';
import type { ItemPhoto } from '../../types/domain';
import { formatDateTimeID, STAGE_LABELS } from '../../lib/formatters';

interface PhotoLightboxProps {
  photo: ItemPhoto | null;
  shoeTitle?: string;
  onClose: () => void;
}

export function PhotoLightbox({ photo, shoeTitle, onClose }: PhotoLightboxProps) {
  if (!photo) return null;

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
              <span className="text-accent uppercase">{STAGE_LABELS[photo.stage]}</span> ·{' '}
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

        <div className="bg-[#0B0B0B] flex items-center justify-center max-h-[78vh] overflow-auto">
          <img
            src={photo.public_url}
            alt={STAGE_LABELS[photo.stage]}
            className="max-h-[78vh] w-auto object-contain"
          />
        </div>
      </div>
    </div>
  );
}

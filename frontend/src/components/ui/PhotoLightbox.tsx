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
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-workshop-surface border border-workshop-border rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-workshop-border">
          <div>
            <p className="text-sm font-semibold text-workshop-text">
              {shoeTitle || 'Foto Progres Sepatu'}
            </p>
            <p className="text-xs text-workshop-muted">
              Tahap: <span className="text-accent font-medium">{STAGE_LABELS[photo.stage]}</span>{' '}
              &bull; {formatDateTimeID(photo.created_at)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 min-w-11 rounded-xl bg-workshop-elevated hover:bg-workshop-border flex items-center justify-center text-workshop-text cursor-pointer"
            aria-label="Tutup foto"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-black flex items-center justify-center max-h-[75vh] overflow-auto">
          <img
            src={photo.public_url}
            alt={STAGE_LABELS[photo.stage]}
            className="max-h-[75vh] w-auto object-contain"
          />
        </div>
      </div>
    </div>
  );
}

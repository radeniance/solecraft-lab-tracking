import { useState } from 'react';
import { ImageOff } from 'lucide-react';

interface SafePhotoProps {
  src?: string | null;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  variant?: 'thumbnail' | 'featured' | 'lightbox';
}

export function SafePhoto({
  src,
  alt,
  className = 'w-full h-full object-cover',
  loading,
  variant = 'thumbnail',
}: SafePhotoProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const isBroken = !src || failedSrc === src;

  if (isBroken) {
    if (variant === 'lightbox') {
      return (
        <div className="w-full py-16 px-6 flex flex-col items-center justify-center text-center gap-2.5 text-workshop-muted">
          <div className="w-12 h-12 rounded-md bg-workshop-elevated border border-workshop-border flex items-center justify-center">
            <ImageOff className="w-5 h-5 text-workshop-subtle" />
          </div>
          <p className="font-display text-sm font-semibold text-workshop-text">
            Foto sudah diarsipkan atau tidak tersedia
          </p>
          <p className="text-xs text-workshop-subtle max-w-sm leading-relaxed">
            Dokumentasi foto lama otomatis dihapus dari penyimpanan cloud setelah masa arsip 180 hari atau sudah dihapus oleh staff.
          </p>
        </div>
      );
    }

    if (variant === 'featured') {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center text-center p-6 gap-2 bg-workshop-elevated text-workshop-muted">
          <ImageOff className="w-7 h-7 text-workshop-subtle" />
          <p className="font-display text-sm font-semibold text-workshop-text">
            Foto sudah diarsipkan
          </p>
          <p className="text-xs text-workshop-subtle max-w-xs leading-relaxed">
            Dokumentasi lama tidak lagi tersedia di penyimpanan cloud.
          </p>
        </div>
      );
    }

    return (
      <div
        title="Foto sudah diarsipkan atau tidak tersedia"
        className="w-full h-full flex flex-col items-center justify-center gap-1 bg-workshop-elevated text-workshop-subtle px-1"
      >
        <ImageOff className="w-4 h-4 shrink-0" />
        <span className="font-mono text-[8px] tracking-[0.08em] uppercase leading-none">
          Arsip
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      onError={() => setFailedSrc(src)}
      className={className}
    />
  );
}

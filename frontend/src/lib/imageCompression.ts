export interface CompressedImageResult {
  file: File;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
}

const MAX_DIMENSION = 1280;
const WEBP_QUALITY = 0.78;
const JPEG_FALLBACK_QUALITY = 0.8;

/**
 * Resizes raw smartphone camera photos to max 1280px longest edge
 * and encodes as WebP (~150-250 KB) with automatic JPEG fallback.
 */
export async function compressWorkshopPhoto(inputFile: File): Promise<CompressedImageResult> {
  const bitmap = await loadImageElement(inputFile);

  let targetWidth = bitmap.width;
  let targetHeight = bitmap.height;

  if (targetWidth > MAX_DIMENSION || targetHeight > MAX_DIMENSION) {
    if (targetWidth >= targetHeight) {
      targetHeight = Math.round((targetHeight * MAX_DIMENSION) / targetWidth);
      targetWidth = MAX_DIMENSION;
    } else {
      targetWidth = Math.round((targetWidth * MAX_DIMENSION) / targetHeight);
      targetHeight = MAX_DIMENSION;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung kompresi gambar Canvas');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

  let blob = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY);
  let ext = 'webp';
  let mime = 'image/webp';

  // Fallback for older browsers that return image/png instead of image/webp
  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', JPEG_FALLBACK_QUALITY);
    ext = 'jpg';
    mime = 'image/jpeg';
  }

  // Secondary pass at slightly lower quality if still > 900 KB
  if (blob && blob.size > 900 * 1024) {
    blob = await canvasToBlob(canvas, mime, 0.65);
  }

  if (!blob) {
    throw new Error('Gagal mengompresi foto progres');
  }

  const baseName = inputFile.name.replace(/\.[^/.]+$/, '') || 'solecraft-photo';
  const compressedFile = new File([blob], `${baseName}.${ext}`, {
    type: mime,
    lastModified: Date.now(),
  });

  return {
    file: compressedFile,
    originalBytes: inputFile.size,
    compressedBytes: compressedFile.size,
    width: targetWidth,
    height: targetHeight,
  };
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('File foto tidak dapat dibaca'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

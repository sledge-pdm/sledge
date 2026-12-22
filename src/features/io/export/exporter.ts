import { encode as encodeWebp } from '@jsquash/webp';
import { createOpacityMask, type Layer, maskToSvgPath, toUint8Array } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { EXPORT_TYPES, type ExportableTypes } from '~/features/io/export/types';
import { canvasRenderer } from '~/webgl/CanvasRenderer';

export type ExportTarget = 'canvas' | Layer;

export interface ExportBlobOptions {
  quality?: number;
  scale?: number;
}

type EncoderFn = (
  buffer: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
  options: { quality?: number; scale: number }
) => Promise<Blob> | Blob;

function normalizeBlobQuality(quality?: number): number | undefined {
  if (quality === undefined || !Number.isFinite(quality)) return undefined;
  const scaled = quality > 1 ? quality / 100 : quality;
  return Math.max(0, Math.min(1, scaled));
}

function readExportRgba(target: ExportTarget): { buffer: Uint8ClampedArray<ArrayBuffer>; width: number; height: number } {
  const { width, height } = project.canvas.size;
  if (target === 'canvas') {
    const includeBackground = canvasRenderer ? canvasRenderer.getIncludeBackground() : true;
    const buffer = project.canvas.readCompositedRgba({ includeBackground }) as Uint8ClampedArray<ArrayBuffer>;
    return { buffer, width, height };
  }
  const buffer = project.layers.readRgba(target.id) as Uint8ClampedArray<ArrayBuffer>;
  return { buffer, width, height };
}

function buildScaledCanvas(buffer: Uint8ClampedArray<ArrayBuffer>, width: number, height: number, scale: number): HTMLCanvasElement {
  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;
  offscreen.getContext('2d')!.putImageData(new ImageData(buffer, width, height), 0, 0);

  if (scale === 1) return offscreen;

  const scaled = document.createElement('canvas');
  scaled.width = Math.round(width * scale);
  scaled.height = Math.round(height * scale);
  const ctxScaled = scaled.getContext('2d')!;
  ctxScaled.imageSmoothingEnabled = false;
  ctxScaled.drawImage(offscreen, 0, 0, scaled.width, scaled.height);
  return scaled;
}

function buildScaledImageData(buffer: Uint8ClampedArray<ArrayBuffer>, width: number, height: number, scale: number): ImageData {
  if (scale === 1) {
    return new ImageData(buffer, width, height);
  }
  const scaled = buildScaledCanvas(buffer, width, height, scale);
  return scaled.getContext('2d')!.getImageData(0, 0, scaled.width, scaled.height);
}

function encodeCanvasBlob(format: 'png' | 'jpeg' | 'webp_lossy'): EncoderFn {
  return (buffer, width, height, { quality = 0.92, scale }) => {
    const mimeType = EXPORT_TYPES[format].mimeType;
    if (!mimeType) {
      throw new Error('Export Error: Mime Type not found.');
    }
    const offscreen = buildScaledCanvas(buffer, width, height, scale);
    const normalizedQuality = format === 'png' ? undefined : normalizeBlobQuality(quality);
    return new Promise<Blob>((resolve, reject) => {
      offscreen.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Export Error: toBlob returned null'));
        },
        mimeType,
        normalizedQuality
      );
    });
  };
}

const encodeLosslessWebp: EncoderFn = async (buffer, width, height, { scale }) => {
  const scaledImageData = buildScaledImageData(buffer, width, height, scale);
  const webpBuffer = await encodeWebp(scaledImageData, { lossless: 1 });
  return new Blob([new Uint8Array(webpBuffer)], { type: 'image/webp' });
};

const encodeSvg: EncoderFn = (buffer, width, height, { scale }) => {
  const mask = createOpacityMask(toUint8Array(buffer), width, height);
  const svgPath = maskToSvgPath(mask, width, height, 0, 0);
  const scaledWidth = Math.round(width * scale);
  const scaledHeight = Math.round(height * scale);

  const svgContent = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${scaledWidth}" height="${scaledHeight}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <clipPath id="clipPath">
    <path d="${svgPath}" fill="black" />
  </clipPath>
  <path d="${svgPath}" fill="black" />
</svg>`;

  return new Blob([svgContent], { type: 'image/svg+xml' });
};

const ENCODERS: Record<ExportableTypes, EncoderFn> = {
  png: encodeCanvasBlob('png'),
  jpeg: encodeCanvasBlob('jpeg'),
  webp_lossy: encodeCanvasBlob('webp_lossy'),
  webp_lossless: encodeLosslessWebp,
  svg: encodeSvg,
};

export async function exportToBlob(target: ExportTarget, format: ExportableTypes, options?: ExportBlobOptions): Promise<Blob> {
  const encoder = ENCODERS[format];
  if (!encoder) {
    throw new Error('Export Error: Exporter not defined');
  }
  const { width, height } = project.canvas.size;
  if (format === 'svg' && (width > 128 || height > 128)) {
    throw new Error('SVG export is only supported for images 128x128 or smaller');
  }

  const { buffer } = readExportRgba(target);
  return await encoder(buffer, width, height, {
    quality: options?.quality,
    scale: options?.scale ?? 1,
  });
}

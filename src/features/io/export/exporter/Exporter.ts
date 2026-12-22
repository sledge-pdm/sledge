import { Layer } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { EXPORT_TYPES } from '~/features/io/export/types';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { canvasRenderer } from '~/webgl/CanvasRenderer';

export abstract class Exporter {
  abstract canvasToBlob(quality?: number, scale?: number): Promise<Blob>;
  abstract layerToBlob(layer: Layer, quality?: number, scale?: number): Promise<Blob>;
}

export async function convertCanvasToBlob(format: 'png' | 'jpeg' | 'webp_lossy', quality: number = 0.92, scale: number = 1): Promise<Blob> {
  const includeBackground = canvasRenderer ? canvasRenderer.getIncludeBackground() : true;
  const buffer = new Uint8ClampedArray(project.canvas.readCompositedRgba({ includeBackground }));
  const offscreen = getScaledCanvas(buffer, scale);
  const mimeType = EXPORT_TYPES[format].mimeType;
  if (!mimeType) {
    throw new Error('Export Error: Mime Type not found.');
  }
  return new Promise<Blob>((resolve, reject) => {
    offscreen.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Export Error: toBlob returned null'));
      },
      mimeType,
      quality
    );
  });
}

export async function convertLayerToBlob(
  layer: Layer,
  format: 'png' | 'jpeg' | 'webp_lossy',
  quality: number = 0.92,
  scale: number = 1
): Promise<Blob> {
  const buffer = new Uint8ClampedArray(project.layers.readRgba(layer.id));
  const offscreen = getScaledCanvas(buffer, scale);
  const mimeType = EXPORT_TYPES[format].mimeType;
  if (!mimeType) {
    throw new Error('Export Error: Mime Type not found.');
  }
  return new Promise<Blob>((resolve, reject) => {
    offscreen.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Export Error: toBlob returned null'));
      },
      mimeType,
      quality
    );
  });
}

export function getScaledCanvas(buffer: Uint8ClampedArray<ArrayBuffer>, scale: number = 1) {
  const { width, height } = projectStore.canvas.size;

  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;
  const ctx2d = offscreen.getContext('2d')!;

  const imgData = new ImageData(buffer, width, height);
  ctx2d.putImageData(imgData, 0, 0);

  let target = offscreen;
  if (scale !== 1) {
    const scaled = document.createElement('canvas');
    scaled.width = Math.round(width * scale);
    scaled.height = Math.round(height * scale);
    const ctxScaled = scaled.getContext('2d')!;
    ctxScaled.imageSmoothingEnabled = false;
    ctxScaled.drawImage(offscreen, 0, 0, scaled.width, scaled.height);
    target = scaled;
  }

  return target;
}

export function getScaledBuffer(buffer: Uint8ClampedArray<ArrayBuffer>, scale: number = 1): ImageData {
  const { width, height } = projectStore.canvas.size;

  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;
  const ctx2d = offscreen.getContext('2d')!;
  const imgData = new ImageData(buffer, width, height);
  ctx2d.putImageData(imgData, 0, 0);

  const scaled = document.createElement('canvas');
  const scaledWidth = Math.round(width * scale);
  const scaledHeight = Math.round(height * scale);

  scaled.width = scaledWidth;
  scaled.height = scaledHeight;
  const ctxScaled = scaled.getContext('2d')!;
  ctxScaled.imageSmoothingEnabled = false;
  ctxScaled.drawImage(offscreen, 0, 0, scaled.width, scaled.height);

  return scaled.getContext('2d')!.getImageData(0, 0, scaledWidth, scaledHeight);
}

import { combineSelectionMasks, hasMaskPixels, selectColorRangeMask, type RGBA } from '@sledge-pdm/engine';
import type { ColorSelectionMode } from './types';

export { hasMaskPixels, selectColorRangeMask };

export function mergeSelectionMasks(baseMask: Uint8Array | undefined, nextMask: Uint8Array, mode: ColorSelectionMode): Uint8Array {
  return combineSelectionMasks(baseMask, nextMask, mode);
}

export function readColorFromBuffer(buffer: Uint8Array | Uint8ClampedArray, width: number, height: number, x: number, y: number): RGBA | undefined {
  if (x < 0 || y < 0 || x >= width || y >= height) return undefined;
  const idx = (y * width + x) * 4;
  return [buffer[idx] ?? 0, buffer[idx + 1] ?? 0, buffer[idx + 2] ?? 0, buffer[idx + 3] ?? 0];
}

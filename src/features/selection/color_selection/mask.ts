import { combineSelectionMasks, hasMaskPixels, selectColorRangeMask } from '@sledge-pdm/engine';
import type { ColorSelectionMode } from './types';

export { hasMaskPixels, selectColorRangeMask };

export function mergeSelectionMasks(baseMask: Uint8Array | undefined, nextMask: Uint8Array, mode: ColorSelectionMode): Uint8Array {
  return combineSelectionMasks(baseMask, nextMask, mode);
}

import type { RGBA, SelectionCombineMode } from '@sledge-pdm/engine';
import type { ToolCategoryId } from '~/features/tools/ToolTypes';

export type ColorSelectionTarget = 'layer' | 'canvas';
export type ColorSelectionMode = SelectionCombineMode;

export interface ColorSelectionState {
  isOpen: boolean;
  isPipetteActive: boolean;
  target: ColorSelectionTarget;
  mode: ColorSelectionMode;
  threshold: number;
  targetColor: RGBA;
  restoreToolId?: ToolCategoryId;
}

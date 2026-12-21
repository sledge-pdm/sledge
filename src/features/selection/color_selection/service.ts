import type { RGBA } from '@sledge-pdm/engine';
import { currentColor } from '~/features/color';
import { logUserInfo, logUserWarn } from '~/features/log/service';
import { selectionManager } from '~/features/selection/SelectionManager';
import SelectionMask from '~/features/selection/SelectionMask';
import { getActiveToolCategoryId, setActiveToolCategory } from '~/features/tools/ToolController';
import { TOOL_CATEGORIES } from '~/features/tools/Tools';
import { hasMaskPixels, mergeSelectionMasks, readColorFromBuffer, selectColorRangeMask } from './mask';
import { buildColorSelectionSource } from './source';
import {
  colorSelectionStore,
  createDefaultColorSelectionState,
  getColorSelectionPipetteSource,
  setColorSelectionPipetteSource,
  setColorSelectionStore,
} from './store';
import type { ColorSelectionMode, ColorSelectionTarget } from './types';

const cloneColor = (color: RGBA): RGBA => [color[0], color[1], color[2], color[3]];

const clearPipetteState = () => {
  setColorSelectionStore('isPipetteActive', false);
  setColorSelectionStore('restoreToolId', undefined);
  setColorSelectionPipetteSource(undefined);
};

const refreshPipetteSource = () => {
  if (!colorSelectionStore.isPipetteActive) return;
  setColorSelectionPipetteSource(buildColorSelectionSource(colorSelectionStore.target));
};

export function openColorSelectionDialog() {
  if (colorSelectionStore.isOpen) return;
  resetColorSelectionState();
  setColorSelectionStore('isOpen', true);
  setColorSelectionStore('targetColor', cloneColor(currentColor()));
}

export function closeColorSelectionDialog() {
  cancelColorSelectionPipette();
  setColorSelectionStore('isOpen', false);
}

export function setColorSelectionTarget(target: ColorSelectionTarget) {
  setColorSelectionStore('target', target);
  refreshPipetteSource();
}

export function setColorSelectionMode(mode: ColorSelectionMode) {
  setColorSelectionStore('mode', mode);
}

export function setColorSelectionThreshold(threshold: number) {
  setColorSelectionStore('threshold', Math.max(0, Math.min(255, Math.round(threshold))));
}

export function setColorSelectionTargetColor(color: RGBA) {
  setColorSelectionStore('targetColor', cloneColor(color));
}

export function getColorSelectionTargetColor(): RGBA {
  return cloneColor(colorSelectionStore.targetColor);
}

export function isColorSelectionPipetteActive(): boolean {
  return colorSelectionStore.isPipetteActive;
}

export function shouldRestoreToolAfterColorSelectionPipette(): boolean {
  return !!colorSelectionStore.restoreToolId;
}

export function getColorSelectionPreviewColor(x: number, y: number): RGBA | undefined {
  if (!colorSelectionStore.isPipetteActive) return undefined;
  const source = getColorSelectionPipetteSource();
  if (!source) return undefined;
  return readColorFromBuffer(source.buffer, source.width, source.height, x, y);
}

export function startColorSelectionPipette() {
  const source = buildColorSelectionSource(colorSelectionStore.target);
  if (!source) {
    logUserWarn('Failed to start color selection pipette.');
    return false;
  }

  const activeToolId = getActiveToolCategoryId();
  setColorSelectionStore('isPipetteActive', true);
  setColorSelectionStore('restoreToolId', activeToolId === TOOL_CATEGORIES.PIPETTE ? undefined : activeToolId);
  setColorSelectionPipetteSource(source);

  if (activeToolId !== TOOL_CATEGORIES.PIPETTE) {
    setActiveToolCategory(TOOL_CATEGORIES.PIPETTE);
  }

  return true;
}

export function completeColorSelectionPipette(sampledColor?: RGBA, options?: { keepPipetteActive?: boolean }) {
  if (sampledColor) {
    setColorSelectionTargetColor(sampledColor);
  }

  if (options?.keepPipetteActive) {
    refreshPipetteSource();
    return;
  }

  clearPipetteState();
}

export function cancelColorSelectionPipette() {
  const restoreToolId = colorSelectionStore.restoreToolId;
  clearPipetteState();

  if (restoreToolId && getActiveToolCategoryId() === TOOL_CATEGORIES.PIPETTE) {
    setActiveToolCategory(restoreToolId);
  }
}

export function applyColorSelection() {
  const source = getColorSelectionPipetteSource() ?? buildColorSelectionSource(colorSelectionStore.target);
  if (!source) {
    logUserWarn('Failed to build color selection source.');
    return false;
  }

  const mask = selectColorRangeMask(source.buffer, source.width, source.height, colorSelectionStore.targetColor, colorSelectionStore.threshold);
  const currentSelection = selectionManager.getBack();
  const baseMask =
    currentSelection && currentSelection.getWidth() === source.width && currentSelection.getHeight() === source.height
      ? currentSelection.getMask()
      : undefined;
  const mergedMask = mergeSelectionMasks(baseMask, mask, colorSelectionStore.mode);
  const hasPixels = hasMaskPixels(mergedMask);
  const selection = hasPixels ? new SelectionMask(source.width, source.height, mergedMask) : undefined;

  selectionManager.commitBack(selection, { label: 'color selection' });

  if (hasPixels) {
    logUserInfo('Color selection applied.');
  } else {
    logUserInfo('Color selection cleared.');
  }

  return hasPixels;
}

export function resetColorSelectionState() {
  const defaults = createDefaultColorSelectionState();
  setColorSelectionStore('isOpen', defaults.isOpen);
  setColorSelectionStore('isPipetteActive', defaults.isPipetteActive);
  setColorSelectionStore('target', defaults.target);
  setColorSelectionStore('mode', defaults.mode);
  setColorSelectionStore('threshold', defaults.threshold);
  setColorSelectionStore('targetColor', cloneColor(currentColor()));
  setColorSelectionStore('restoreToolId', defaults.restoreToolId);
  setColorSelectionPipetteSource(undefined);
}

export function syncColorSelectionColorToCurrentColor() {
  setColorSelectionTargetColor(currentColor());
}

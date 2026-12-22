import type { RGBA } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { currentColor } from '~/features/color';
import { logUserInfo, logUserWarn } from '~/features/log/service';
import { perfCollector } from '~/features/perf';
import { selectionManager } from '~/features/selection/SelectionManager';
import SelectionMask from '~/features/selection/SelectionMask';
import { getActiveToolCategoryId, setActiveToolCategory } from '~/features/tools/ToolController';
import { TOOL_CATEGORIES } from '~/features/tools/Tools';
import { hasMaskPixels, mergeSelectionMasks, selectColorRangeMask } from './mask';
import { colorSelectionStore, createDefaultColorSelectionState, setColorSelectionStore } from './store';
import type { ColorSelectionMode, ColorSelectionTarget } from './types';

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
  const px = Math.floor(x);
  const py = Math.floor(y);
  if (colorSelectionStore.target === 'canvas') {
    return project.canvas.readCompositedPixel(px, py, { includeBackground: false });
  }
  const activeId = project.layers.activeId;
  if (!activeId) return undefined;
  return project.layers.readPixel(activeId, px, py);
}

export function startColorSelectionPipette() {
  if (!canReadColorSelectionTarget(colorSelectionStore.target)) {
    logUserWarn('Failed to start color selection pipette.');
    return false;
  }

  const activeToolId = getActiveToolCategoryId();
  setColorSelectionStore('isPipetteActive', true);
  setColorSelectionStore('restoreToolId', activeToolId === TOOL_CATEGORIES.PIPETTE ? undefined : activeToolId);

  if (activeToolId !== TOOL_CATEGORIES.PIPETTE) {
    setActiveToolCategory(TOOL_CATEGORIES.PIPETTE);
  }

  return true;
}

export function completeColorSelectionPipette(sampledColor?: RGBA, options?: { keepPipetteActive?: boolean }) {
  if (sampledColor) {
    setColorSelectionTargetColor(sampledColor);
  }

  if (options?.keepPipetteActive) return;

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
  const { width, height } = project.canvas.size;
  return perfCollector.measureOpSync(
    {
      kind: 'selection.color',
      category: 'selection',
      mode: 'oneshot',
      params: {
        target: colorSelectionStore.target,
        mode: colorSelectionStore.mode,
        threshold: colorSelectionStore.threshold,
      },
    },
    (op) => {
      const tRead0 = op ? performance.now() : 0;
      const buffer = readColorSelectionTargetBuffer(colorSelectionStore.target);
      if (op) op.addPhase('readBuffer', performance.now() - tRead0);
      if (!buffer || width <= 0 || height <= 0) {
        logUserWarn('Failed to build color selection source.');
        return false;
      }

      const tMask0 = op ? performance.now() : 0;
      const mask = selectColorRangeMask(buffer, width, height, colorSelectionStore.targetColor, colorSelectionStore.threshold);
      const currentMask = project.selection.getBinaryMask();
      const baseMask = currentMask && currentMask.length === width * height ? currentMask : undefined;
      const mergedMask = mergeSelectionMasks(baseMask, mask, colorSelectionStore.mode);
      const hasPixels = hasMaskPixels(mergedMask);
      if (op) op.addPhase('computeMask', performance.now() - tMask0);

      const tCommit0 = op ? performance.now() : 0;
      selectionManager.commitBack(hasPixels ? new SelectionMask(width, height, mergedMask) : undefined, {
        label: 'color selection',
      });
      if (op) op.addPhase('commit', performance.now() - tCommit0);

      if (hasPixels) {
        logUserInfo('Color selection applied.');
      } else {
        logUserInfo('Color selection cleared.');
      }

      return hasPixels;
    }
  );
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
}

export function syncColorSelectionColorToCurrentColor() {
  setColorSelectionTargetColor(currentColor());
}

function cloneColor(color: RGBA): RGBA {
  return [color[0], color[1], color[2], color[3]];
}

function clearPipetteState() {
  setColorSelectionStore('isPipetteActive', false);
  setColorSelectionStore('restoreToolId', undefined);
}

function canReadColorSelectionTarget(target: ColorSelectionTarget): boolean {
  const { width, height } = project.canvas.size;
  if (width <= 0 || height <= 0) return false;
  if (target === 'canvas') return true;
  return Boolean(project.layers.getActive());
}

function readColorSelectionTargetBuffer(target: ColorSelectionTarget): Uint8ClampedArray | undefined {
  const { width, height } = project.canvas.size;
  if (width <= 0 || height <= 0) return undefined;
  if (target === 'canvas') {
    return project.canvas.readCompositedRgba({ includeBackground: false });
  }
  const activeLayer = project.layers.getActive();
  if (!activeLayer) return undefined;
  return project.layers.readRgba(activeLayer.id);
}

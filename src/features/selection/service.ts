import { Vec2 } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { activeLayer } from '~/features/layer';
import { logUserInfo } from '~/features/log/service';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { selectionManager } from '~/features/selection/SelectionManager';
import { toolStore } from '~/stores/EditorStores';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { requestCanvasRender } from '~/webgl/service';
import { computeMaskBBox, extractSelectionBufferFromMask } from './selectionBuffer';

export function isDrawingAllowed(pos: Vec2, checkState?: boolean): boolean {
  const limitMode = toolStore.selectionLimitMode;
  if (checkState) {
    if (limitMode === 'none') {
      return true;
    }
    if (!selectionManager.hasSelection()) {
      return true;
    }
  }
  const isInSelection = isPositionWithinSelection(pos);
  if (limitMode === 'inside') {
    return isInSelection;
  } else if (limitMode === 'outside') {
    return !isInSelection;
  }

  return true;
}

export function isPositionWithinSelection(pos: Vec2): boolean {
  const selection = selectionManager.getSelection();
  const offset = selectionManager.getOffset();
  if (!selection) return false;
  return (
    selection.get({
      x: Math.floor(pos.x - offset.x),
      y: Math.floor(pos.y - offset.y),
    }) !== 0
  );
}

export function cancelSelection() {
  const wasMoving = floatingMoveManager.isMoving();
  const hadSelection = selectionManager.hasSelection();
  if (wasMoving) {
    floatingMoveManager.cancel();
  }
  selectionManager.clearAll();

  requestCanvasRender('selection cancelled');

  if (wasMoving || hadSelection) {
    logUserInfo('Selection cancelled.');
  }
}

export function commitMove() {
  const wasMoving = floatingMoveManager.isMoving();
  floatingMoveManager.commit();
  if (wasMoving) {
    logUserInfo('Selection move committed.');
  }
}

export function cancelMove() {
  const wasMoving = floatingMoveManager.isMoving();
  floatingMoveManager.cancel();

  requestCanvasRender('move cancelled');

  if (wasMoving) {
    logUserInfo('Selection move cancelled.');
  }
}

export function getCurrentSelectionBuffer():
  | {
      buffer: Uint8ClampedArray;
      bbox: { x: number; y: number; width: number; height: number };
    }
  | undefined {
  const width = projectStore.canvas.size.width;
  const height = projectStore.canvas.size.height;
  selectionManager.commitOffset();
  const mask = selectionManager.getSelection()?.getMask();
  if (!mask) return;

  const active = activeLayer();
  if (!active) return;
  const sourceBuffer = project.layers.readRgba(active.id);
  return extractSelectionBufferFromMask(sourceBuffer, mask, width, height);
}

export { convertSelectionToImage, deleteSelectedArea, invertSelectionArea } from './actions';
export { computeMaskBBox };

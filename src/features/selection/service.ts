import { type Rect2D, type Vec2 } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { logUserInfo } from '~/features/log/service';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { selectionManager } from '~/features/selection/SelectionManager';
import { computeMaskBBox, extractSelectionBufferFromLayer } from './selectionBuffer';

export function isPositionWithinSelection(pos: Vec2): boolean {
  const selection = selectionManager.getSelection();
  if (!selection) return false;
  const { width, height } = project.canvas.size;
  const offset = selectionManager.getOffset();
  const x = Math.floor(pos.x - offset.x);
  const y = Math.floor(pos.y - offset.y);
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  return selection[y * width + x] !== 0;
}

export function cancelSelection() {
  const wasMoving = floatingMoveManager.isMoving();
  const hadSelection = selectionManager.hasSelection();
  if (wasMoving) {
    floatingMoveManager.cancel();
  }
  selectionManager.clearAll();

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

  if (wasMoving) {
    logUserInfo('Selection move cancelled.');
  }
}

export function getCurrentSelectionBuffer():
  | {
      buffer: Uint8ClampedArray;
      bbox: Rect2D;
    }
  | undefined {
  selectionManager.commitOffset();
  const mask = selectionManager.getSelection();
  if (!mask) return undefined;

  const active = project.layers.getActive() ?? project.layers.list[0];
  if (!active) return undefined;
  const bounds = selectionManager.getFront() ? undefined : project.selection.getBounds();
  return extractSelectionBufferFromLayer(active.id, mask, bounds);
}

export { convertSelectionToImage, deleteSelectedArea, invertSelectionArea } from './actions';
export { computeMaskBBox };

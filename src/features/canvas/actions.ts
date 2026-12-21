import { Size2D, Vec2 } from '@sledge-pdm/engine';
import { hasActiveStroke, project } from '~/engine';
import { logUserError } from '~/features/log/service';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { setInteractStore } from '~/stores/EditorStores';
import { requestCanvasRender } from '~/webgl/service';
import { isValidCanvasSize } from './service';

export interface ChangeCanvasSizeOptions {
  srcOrigin?: Vec2;
  destOrigin?: Vec2;
  register?: boolean;
}

export function changeCanvasSize(newSize: Size2D, options: ChangeCanvasSizeOptions = {}): boolean {
  const { register = true, srcOrigin = { x: 0, y: 0 }, destOrigin = { x: 0, y: 0 } } = options;
  if (!isValidCanvasSize(newSize)) return false;

  const open: string[] = [];
  if (hasActiveStroke()) open.push('stroke');
  if (floatingMoveManager.isMoving()) open.push('move');
  if (open.length > 0) {
    logUserError(`commit or cancel ${open.join(', ')} before resizing the canvas.`, { label: 'Canvas' });
    return false;
  }

  const changed = project.canvas.resize(newSize, { register, srcOrigin, destOrigin });
  if (!changed) return false;

  setInteractStore('isCanvasSizeFrameMode', false);
  setInteractStore('canvasSizeFrameOffset', { x: 0, y: 0 });
  setInteractStore('canvasSizeFrameSize', { width: 0, height: 0 });

  requestCanvasRender('changeCanvasSize');
  return true;
}

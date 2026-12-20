import { Size2D, Vec2 } from '@sledge-pdm/core';
import { projectSession } from '~/engine';
import { refuseIfExclusiveEditSession } from '~/features/edit_session';
import { setInteractStore } from '~/stores/EditorStores';
import { updateFrascoCanvas } from '~/webgl/service';
import { isValidCanvasSize } from './service';

export interface ChangeCanvasSizeOptions {
  srcOrigin?: Vec2;
  destOrigin?: Vec2;
  register?: boolean;
}

export function changeCanvasSize(newSize: Size2D, options: ChangeCanvasSizeOptions = {}): boolean {
  const { register = true, srcOrigin: src = { x: 0, y: 0 }, destOrigin: dest = { x: 0, y: 0 } } = options;
  if (!isValidCanvasSize(newSize)) return false;
  if (refuseIfExclusiveEditSession('resizing the canvas')) return false;

  const changed = projectSession.resizeCanvas(newSize, src, dest, { register });
  if (!changed) return false;

  setInteractStore('isCanvasSizeFrameMode', false);
  setInteractStore('canvasSizeFrameOffset', { x: 0, y: 0 });
  setInteractStore('canvasSizeFrameSize', { width: 0, height: 0 });

  updateFrascoCanvas('changeCanvasSize');
  return true;
}

import { Size2D, Vec2 } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { refuseIfGestureOpen } from '~/features/canvas/interactionGuard';
import { perfCollector } from '~/features/perf';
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
  if (refuseIfGestureOpen('resizing the canvas', 'Canvas')) return false;

  const fromSize = project.canvas.size;
  return perfCollector.measureOpSync(
    {
      kind: 'canvas.resize',
      category: 'canvas',
      mode: 'oneshot',
      params: {
        fromW: fromSize.width,
        fromH: fromSize.height,
        toW: newSize.width,
        toH: newSize.height,
      },
    },
    (op) => {
      const t0 = op ? performance.now() : 0;
      const changed = project.canvas.resize(newSize, { register, srcOrigin, destOrigin });
      if (op) op.addPhase('execute', performance.now() - t0);
      if (!changed) return false;

      setInteractStore('isCanvasSizeFrameMode', false);
      setInteractStore('canvasSizeFrameOffset', { x: 0, y: 0 });
      setInteractStore('canvasSizeFrameSize', { width: 0, height: 0 });

      requestCanvasRender('changeCanvasSize');
      return true;
    }
  );
}

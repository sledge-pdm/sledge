import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { project } from '~/engine';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { selectionManager } from '~/features/selection/SelectionManager';
import { MoveTool } from '~/features/tools/behaviors/move/MoveTool';
import { setInteractStore } from '~/stores/EditorStores';
import { defaultInteractStore } from '~/stores/editor/InteractStore';
import { disposeWebGLCanvas } from '../../../../../support/e2e';
import { buildLayer, registerLayers, resetStore, setupWebGL } from '../../../history/helpers';

const args = (x: number, y: number) => ({
  layerId: 'layer-1',
  rawPosition: { x, y },
  position: { x, y },
  color: [0, 0, 0, 255] as [number, number, number, number],
});

describe('MoveTool (e2e)', () => {
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    canvas = setupWebGL();
    resetStore([buildLayer('layer-1')], { width: 3, height: 2 });
    project.history.clear();
    selectionManager.clearAll();
    floatingMoveManager.cancel();
    setInteractStore({ ...defaultInteractStore });
  });

  afterEach(() => {
    floatingMoveManager.cancel();
    selectionManager.clearAll();
    project.history.clear();
    disposeWebGLCanvas();
    canvas.remove();
  });

  it('starts full-layer move when selection is empty and updates floating offset on drag', () => {
    registerLayers(
      [buildLayer('layer-1')],
      3,
      2,
      new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    );

    const tool = new MoveTool();
    const start = tool.onStart(args(1, 0));
    const move = tool.onMove(args(2, 1));
    const end = tool.onEnd(args(2, 1));

    const active = floatingMoveManager.getMove();
    expect(start).toEqual({ shouldUpdate: false });
    expect(move).toEqual({ shouldUpdate: false });
    expect(end).toEqual({ shouldUpdate: false });
    expect(floatingMoveManager.isMoving()).toBe(true);
    expect(active?.origin).toEqual({ x: 0, y: 0 });
    expect(active?.floatingSize.width).toBe(3);
    expect(active?.floatingSize.height).toBe(2);
    expect(active?.getOffset()).toEqual({ x: 1, y: 1 });
    expect(selectionManager.hasSelection()).toBe(false);
  });

  it('moves selected fragment and commit applies buffer/selection offset', () => {
    const source = new Uint8ClampedArray([0, 0, 0, 0, 10, 20, 30, 255, 40, 50, 60, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    registerLayers([buildLayer('layer-1')], 3, 2, source);

    const selection = new Uint8Array(3 * 2);
    selection[1] = 1;
    selection[2] = 1;
    selectionManager.setBack(selection);

    const tool = new MoveTool();
    tool.onStart(args(1, 0));
    tool.onMove(args(2, 0));
    floatingMoveManager.commit();

    expect(floatingMoveManager.isMoving()).toBe(false);
    expect(selectionManager.getBounds()).toEqual({ x: 2, y: 0, width: 1, height: 1 });
    const movedTop = project.layers.readPixel('layer-1', 2, 0);
    expect(movedTop).toEqual([10, 20, 30, 255]);
    expect(project.layers.readPixel('layer-1', 1, 0)).toEqual([0, 0, 0, 0]);
    expect(project.history.canUndo).toBe(true);
  });

  it('returns no-op on move when start has not initialized floating move', () => {
    const tool = new MoveTool();

    const move = tool.onMove(args(1, 1));
    const end = tool.onEnd(args(1, 1));

    expect(move).toEqual({ shouldUpdate: false });
    expect(end).toEqual({ shouldUpdate: false });
  });

  it('does not change offset when drag delta is zero', () => {
    registerLayers([buildLayer('layer-1')], 3, 2, new Uint8ClampedArray(3 * 2 * 4));
    const tool = new MoveTool();

    tool.onStart(args(1, 1));
    const move = tool.onMove(args(1, 1));

    expect(move).toEqual({ shouldUpdate: false });
    expect(floatingMoveManager.getOffset()).toEqual({ x: 0, y: 0 });
  });
});

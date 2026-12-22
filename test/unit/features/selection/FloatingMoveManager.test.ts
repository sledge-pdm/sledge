import { BlendMode } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getActiveFloatingMove, project } from '~/engine';
import { selectionManager } from '~/features/selection/SelectionManager';

const mocks = vi.hoisted(() => ({
  requestCanvasRender: vi.fn(),
  logSystemError: vi.fn(),
}));

vi.mock('~/webgl/service', () => ({
  requestCanvasRender: mocks.requestCanvasRender,
}));

vi.mock('~/features/log/service', () => ({
  logSystemError: mocks.logSystemError,
  logSystemInfo: vi.fn(),
}));

import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';

const pixelAt = (buffer: Uint8ClampedArray, width: number, x: number, y: number) => {
  const idx = (y * width + x) * 4;
  return [buffer[idx], buffer[idx + 1], buffer[idx + 2], buffer[idx + 3]];
};

const makeBuffer = (width: number, height: number, color: [number, number, number, number]) => {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    out[idx] = color[0];
    out[idx + 1] = color[1];
    out[idx + 2] = color[2];
    out[idx + 3] = color[3];
  }
  return out;
};

const makeMask = (width: number, height: number, points: Array<{ x: number; y: number }>): Uint8Array => {
  const mask = new Uint8Array(width * height);
  for (const p of points) mask[p.y * width + p.x] = 1;
  return mask;
};

describe('features/selection/FloatingMoveManager', () => {
  beforeEach(() => {
    project.io.resetWithLayers(
      [
        {
          id: 'layer-1',
          name: 'Layer 1',
          visible: true,
          opacity: 1,
          blendMode: BlendMode.normal,
          rgba: makeBuffer(3, 3, [10, 20, 30, 255]),
        },
      ],
      { width: 3, height: 3 }
    );
    selectionManager.clearAll();
    floatingMoveManager.cancel();

    mocks.requestCanvasRender.mockReset();
    mocks.logSystemError.mockReset();
  });

  it('startMove opens a FloatingMove overlay without mutating committed layer', () => {
    const mask = makeMask(3, 3, [{ x: 1, y: 1 }]);

    floatingMoveManager.startMove({
      targetLayerId: 'layer-1',
      buffer: makeBuffer(1, 1, [255, 0, 0, 255]),
      width: 1,
      height: 1,
      origin: { x: 1, y: 1 },
      offset: { x: 0, y: 0 },
      liftedMask: mask,
    });

    expect(floatingMoveManager.isMoving()).toBe(true);
    expect(getActiveFloatingMove()?.kind).toBe('floatingMove');
    expect(pixelAt(project.layers.readRgba('layer-1'), 3, 1, 1)).toEqual([10, 20, 30, 255]);
    expect(mocks.requestCanvasRender).toHaveBeenCalledWith('floating-move');
  });

  it('moveTo updates floating offset', () => {
    floatingMoveManager.startMove({
      targetLayerId: 'layer-1',
      buffer: makeBuffer(1, 1, [255, 0, 0, 255]),
      width: 1,
      height: 1,
      offset: { x: 1, y: 1 },
    });

    floatingMoveManager.moveTo({ x: -2, y: 4 });
    expect(floatingMoveManager.getOffset()).toEqual({ x: -2, y: 4 });
  });

  it('commit with liftedMask atomically updates layer pixels + shifted selection mask and is undoable in one step', () => {
    const selection = makeMask(3, 3, [{ x: 0, y: 0 }]);
    selectionManager.setBack(selection);

    floatingMoveManager.startMove({
      targetLayerId: 'layer-1',
      buffer: makeBuffer(1, 1, [255, 0, 0, 255]),
      width: 1,
      height: 1,
      origin: { x: 0, y: 0 },
      offset: { x: 1, y: 1 },
      liftedMask: selection,
    });

    floatingMoveManager.commit();

    const committed = project.layers.readRgba('layer-1');
    expect(pixelAt(committed, 3, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixelAt(committed, 3, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(selectionManager.getBack()?.[1 * 3 + 1]).toBe(1);
    expect(selectionManager.getBack()?.[0]).toBe(0);
    expect(floatingMoveManager.isMoving()).toBe(false);

    project.history.undo();
    const undone = project.layers.readRgba('layer-1');
    expect(pixelAt(undone, 3, 0, 0)).toEqual([10, 20, 30, 255]);
    expect(pixelAt(undone, 3, 1, 1)).toEqual([10, 20, 30, 255]);
    expect(selectionManager.getBack()?.[0]).toBe(1);
  });

  it('commit without liftedMask clears selection and composites buffer', () => {
    const selection = makeMask(3, 3, [{ x: 2, y: 2 }]);
    selectionManager.setBack(selection);

    floatingMoveManager.startMove({
      targetLayerId: 'layer-1',
      buffer: makeBuffer(1, 1, [255, 0, 0, 255]),
      width: 1,
      height: 1,
      origin: { x: 0, y: 0 },
      offset: { x: 1, y: 2 },
    });

    floatingMoveManager.commit();

    const committed = project.layers.readRgba('layer-1');
    expect(pixelAt(committed, 3, 1, 2)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(committed, 3, 0, 0)).toEqual([10, 20, 30, 255]);
    expect(selectionManager.getSelection()).toBeUndefined();
    expect(floatingMoveManager.isMoving()).toBe(false);
  });

  it('cancel restores original lifted mask and clears overlay', () => {
    const initial = makeMask(3, 3, [{ x: 1, y: 0 }]);

    floatingMoveManager.startMove({
      targetLayerId: 'layer-1',
      buffer: makeBuffer(1, 1, [255, 255, 255, 255]),
      width: 1,
      height: 1,
      offset: { x: 1, y: 1 },
      liftedMask: initial,
    });

    selectionManager.clearAll();
    floatingMoveManager.cancel();

    expect(getActiveFloatingMove()).toBeNull();
    expect(selectionManager.getBack()?.[1]).toBe(1);
    expect(selectionManager.getBack()?.[1 * 3 + 2]).toBe(0);
    expect(floatingMoveManager.isMoving()).toBe(false);
  });

  it('logs error when moveTo/commit is called without active move', () => {
    floatingMoveManager.moveTo({ x: 3, y: 3 });
    floatingMoveManager.commit();

    expect(mocks.logSystemError).toHaveBeenCalled();
  });
});

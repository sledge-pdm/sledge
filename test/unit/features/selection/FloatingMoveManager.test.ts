import { BlendMode, LayerType } from '@sledge-pdm/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { projectSession } from '~/engine';
import { selectionManager } from '~/features/selection/SelectionManager';
import SelectionMask from '~/features/selection/SelectionMask';

const mocks = vi.hoisted(() => ({
  updateFrascoCanvas: vi.fn(),
  logSystemError: vi.fn(),
}));

vi.mock('~/webgl/service', () => ({
  updateFrascoCanvas: mocks.updateFrascoCanvas,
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

describe('features/selection/FloatingMoveManager', () => {
  beforeEach(() => {
    projectSession.resetWithLayers(
      [
        {
          id: 'layer-1',
          name: 'Layer 1',
          type: LayerType.Dot,
          enabled: true,
          opacity: 1,
          mode: BlendMode.normal,
          cutFreeze: false,
          rgba: makeBuffer(3, 3, [10, 20, 30, 255]),
        },
      ],
      { width: 3, height: 3 }
    );
    selectionManager.clearAll();
    floatingMoveManager.cancel();

    mocks.updateFrascoCanvas.mockReset();
    mocks.logSystemError.mockReset();
  });

  it('startMove(selection) opens a floatingMove stage on ProjectSession without mutating committed layer', async () => {
    const mask = new SelectionMask(3, 3);
    mask.setFlag({ x: 1, y: 1 }, 1);

    await floatingMoveManager.startMove(
      {
        buffer: makeBuffer(1, 1, [255, 0, 0, 255]),
        width: 1,
        height: 1,
        offset: { x: 0, y: 0 },
        origin: { x: 1, y: 1 },
      },
      'selection',
      'layer-1',
      mask
    );

    expect(floatingMoveManager.isMoving()).toBe(true);
    expect(floatingMoveManager.getState()).toBe('selection');
    expect(projectSession.getStage().kind).toBe('floatingMove');
    // Committed layer stays untouched until commit()
    expect(pixelAt(projectSession.exportLayerRgbaSync('layer-1'), 3, 1, 1)).toEqual([10, 20, 30, 255]);
    expect(mocks.updateFrascoCanvas).toHaveBeenCalledWith('floating-move');
  });

  it('moveDelta and moveTo update floating offset', async () => {
    await floatingMoveManager.startMove(
      {
        buffer: makeBuffer(1, 1, [255, 0, 0, 255]),
        width: 1,
        height: 1,
        offset: { x: 1, y: 1 },
      },
      'pasted',
      'layer-1'
    );

    await floatingMoveManager.moveDelta({ x: 2, y: -1 });
    expect(floatingMoveManager.getOffset()).toEqual({ x: 3, y: 0 });

    await floatingMoveManager.moveTo({ x: -2, y: 4 });
    expect(floatingMoveManager.getOffset()).toEqual({ x: -2, y: 4 });
  });

  it('commit(selection) atomically updates layer pixels + shifted selection mask and is undoable in one step', async () => {
    const selection = new SelectionMask(3, 3);
    selection.setFlag({ x: 0, y: 0 }, 1);
    selectionManager.setBack(selection);

    await floatingMoveManager.startMove(
      {
        buffer: makeBuffer(1, 1, [255, 0, 0, 255]),
        width: 1,
        height: 1,
        offset: { x: 1, y: 1 },
        origin: { x: 0, y: 0 },
      },
      'selection',
      'layer-1',
      selection
    );

    floatingMoveManager.commit();

    const committed = projectSession.exportLayerRgbaSync('layer-1');
    expect(pixelAt(committed, 3, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixelAt(committed, 3, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(selectionManager.getBack()?.get({ x: 1, y: 1 })).toBe(1);
    expect(selectionManager.getBack()?.get({ x: 0, y: 0 })).toBe(0);
    expect(floatingMoveManager.isMoving()).toBe(false);

    // One undo restores BOTH pixels and selection
    projectSession.undo();
    const undone = projectSession.exportLayerRgbaSync('layer-1');
    expect(pixelAt(undone, 3, 0, 0)).toEqual([10, 20, 30, 255]);
    expect(pixelAt(undone, 3, 1, 1)).toEqual([10, 20, 30, 255]);
    expect(selectionManager.getBack()?.get({ x: 0, y: 0 })).toBe(1);
  });

  it('commit(pasted) clears selection and composites pasted buffer', async () => {
    const selection = new SelectionMask(3, 3);
    selection.setFlag({ x: 2, y: 2 }, 1);
    selectionManager.setBack(selection);

    await floatingMoveManager.startMove(
      {
        buffer: makeBuffer(1, 1, [255, 0, 0, 255]),
        width: 1,
        height: 1,
        origin: { x: 0, y: 0 },
        offset: { x: 1, y: 2 },
      },
      'pasted',
      'layer-1'
    );

    floatingMoveManager.commit();

    const committed = projectSession.exportLayerRgbaSync('layer-1');
    expect(pixelAt(committed, 3, 1, 2)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(committed, 3, 0, 0)).toEqual([10, 20, 30, 255]);
    expect(selectionManager.getSelection()).toBeUndefined();
    expect(floatingMoveManager.isMoving()).toBe(false);
  });

  it('cancel(selection) restores original floating area and clears stage', async () => {
    const initial = new SelectionMask(3, 3);
    initial.setFlag({ x: 1, y: 0 }, 1);

    await floatingMoveManager.startMove(
      {
        buffer: makeBuffer(1, 1, [255, 255, 255, 255]),
        width: 1,
        height: 1,
        offset: { x: 1, y: 1 },
      },
      'selection',
      'layer-1',
      initial
    );

    selectionManager.clearAll();
    floatingMoveManager.cancel();

    expect(projectSession.getStage().kind).toBe('idle');
    expect(selectionManager.getBack()?.get({ x: 1, y: 0 })).toBe(1);
    expect(selectionManager.getBack()?.get({ x: 2, y: 1 })).toBe(0);
    expect(floatingMoveManager.isMoving()).toBe(false);
  });

  it('logs error when move/commit is called without active move', async () => {
    await floatingMoveManager.moveDelta({ x: 1, y: 1 });
    await floatingMoveManager.moveTo({ x: 3, y: 3 });
    floatingMoveManager.commit();

    expect(mocks.logSystemError).toHaveBeenCalled();
  });
});

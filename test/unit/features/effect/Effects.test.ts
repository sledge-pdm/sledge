import { BlendMode, LayerType } from '@sledge-pdm/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  updateFrascoCanvas: vi.fn(),
}));

vi.mock('~/webgl/service', () => ({
  updateFrascoCanvas: mocks.updateFrascoCanvas,
}));

import { projectSession } from '~/engine';
import { applyEffect } from '~/features/effect/Effects';

describe('features/effect/Effects', () => {
  beforeEach(() => {
    mocks.updateFrascoCanvas.mockReset();
    const px = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255]);
    projectSession.resetWithLayers(
      [{ id: 'layer-1', name: 'Layer 1', type: LayerType.Dot, enabled: true, opacity: 1, mode: BlendMode.normal, cutFreeze: false, rgba: px }],
      { width: 2, height: 2 }
    );
  });

  it('returns immediately when layer id is undefined', () => {
    expect(applyEffect(undefined, 'invert', { kind: 'invert' })).toBe(false);
    expect(mocks.updateFrascoCanvas).not.toHaveBeenCalled();
  });

  it('returns when target layer is missing', () => {
    expect(applyEffect('missing-layer', 'invert', { kind: 'invert' })).toBe(false);
    expect(mocks.updateFrascoCanvas).not.toHaveBeenCalled();
  });

  it('applies effect spec, records undoable revision, and requests canvas update when layer exists', () => {
    expect(applyEffect('layer-1', 'invert', { kind: 'invert' })).toBe(true);
    expect(mocks.updateFrascoCanvas).toHaveBeenCalledWith('Apply FX (invert) for layer-1');

    const after = projectSession.exportLayerRgbaSync('layer-1');
    expect([after[0], after[1], after[2], after[3]]).toEqual([245, 235, 225, 255]);

    projectSession.undo();
    const undone = projectSession.exportLayerRgbaSync('layer-1');
    expect([undone[0], undone[1], undone[2], undone[3]]).toEqual([10, 20, 30, 255]);
  });
});

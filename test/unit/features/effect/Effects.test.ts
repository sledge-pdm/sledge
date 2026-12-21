import { BlendMode } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requestCanvasRender: vi.fn(),
}));

vi.mock('~/webgl/service', () => ({
  requestCanvasRender: mocks.requestCanvasRender,
}));

import { getActivePreviewPatches, project } from '~/engine';
import { applyEffect, previewEffect } from '~/features/effect/Effects';

describe('features/effect/Effects', () => {
  beforeEach(() => {
    mocks.requestCanvasRender.mockReset();
    const px = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255]);
    project.io.resetWithLayers([{ id: 'layer-1', name: 'Layer 1', visible: true, opacity: 1, blendMode: BlendMode.normal, rgba: px }], {
      width: 2,
      height: 2,
    });
  });

  it('returns immediately when layer id is undefined', () => {
    expect(applyEffect(undefined, 'invert', { kind: 'invert' })).toBe(false);
    expect(mocks.requestCanvasRender).not.toHaveBeenCalled();
  });

  it('returns when target layer is missing', () => {
    expect(applyEffect('missing-layer', 'invert', { kind: 'invert' })).toBe(false);
    expect(mocks.requestCanvasRender).not.toHaveBeenCalled();
  });

  it('applies effect spec, records undoable revision, and requests canvas update when layer exists', () => {
    expect(applyEffect('layer-1', 'invert', { kind: 'invert' })).toBe(true);
    expect(mocks.requestCanvasRender).toHaveBeenCalledWith('Apply FX (invert) for layer-1');

    const after = project.layers.readRgba('layer-1');
    expect([after[0], after[1], after[2], after[3]]).toEqual([245, 235, 225, 255]);

    project.history.undo();
    const undone = project.layers.readRgba('layer-1');
    expect([undone[0], undone[1], undone[2], undone[3]]).toEqual([10, 20, 30, 255]);
  });

  it('clears active preview patches automatically when project state changes', () => {
    expect(previewEffect('layer-1', { kind: 'invert' })).toBe(true);
    expect(getActivePreviewPatches()).toHaveLength(1);

    project.layers.clear('layer-1');
    expect(getActivePreviewPatches()).toHaveLength(0);

    expect(previewEffect('layer-1', { kind: 'invert' })).toBe(true);
    expect(getActivePreviewPatches()).toHaveLength(1);

    project.history.undo();
    expect(getActivePreviewPatches()).toHaveLength(0);
  });
});

import { BlendMode } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { canvasRenderRev, getActivePreviewPatches, project } from '~/engine';
import { applyEffect, previewEffect } from '~/features/effect/Effects';

describe('features/effect/Effects', () => {
  beforeEach(() => {
    const px = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255]);
    project.io.resetWithLayers([{ id: 'layer-1', name: 'Layer 1', visible: true, opacity: 1, blendMode: BlendMode.normal, rgba: px }], {
      width: 2,
      height: 2,
    });
  });

  it('returns immediately when layer id is undefined', () => {
    const revBefore = canvasRenderRev();
    expect(applyEffect(undefined, 'invert', { kind: 'invert' })).toBe(false);
    expect(canvasRenderRev()).toBe(revBefore);
  });

  it('returns when target layer is missing', () => {
    const revBefore = canvasRenderRev();
    expect(applyEffect('missing-layer', 'invert', { kind: 'invert' })).toBe(false);
    expect(canvasRenderRev()).toBe(revBefore);
  });

  it('applies effect spec, records undoable revision, and marks canvas dirty when layer exists', () => {
    const revBefore = canvasRenderRev();
    expect(applyEffect('layer-1', 'invert', { kind: 'invert' })).toBe(true);
    expect(canvasRenderRev()).toBeGreaterThan(revBefore);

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

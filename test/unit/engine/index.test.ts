import { FloatingMove, Stroke } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAllRenderOverlays,
  collectRenderOverlays,
  finalizeActiveStroke,
  hasActiveStroke,
  project,
  setActiveFloatingMove,
  setActivePreviewPatches,
  setActiveStroke,
  setActiveStrokeFinalizer,
} from '~/engine';

describe('engine singleton and render overlays', () => {
  beforeEach(() => {
    clearAllRenderOverlays();
    project.io.initNew({ width: 8, height: 8 }, { sledgeVersion: '1.0.0' });
  });

  it('collects preview patches, active stroke, and active floating move in compositing order', () => {
    const layer = project.layers.list[0];
    const stroke = new Stroke({
      layerId: layer.id,
      canvasSize: project.canvas.size,
      style: { shape: 'square', color: [255, 0, 0, 255], size: 1, opacity: 1 },
    });
    stroke.stampPoint({ x: 1, y: 1 });
    const patch = stroke.createPatch(project.tiles, layer.surface);
    const move = new FloatingMove({
      targetLayerId: layer.id,
      canvasSize: project.canvas.size,
      liftedMask: null,
      liftBounds: { x: 0, y: 0, width: 0, height: 0 },
      floatingPixels: new Uint8Array([0, 255, 0, 255]),
      floatingSize: { width: 1, height: 1 },
      origin: { x: 0, y: 0 },
      offset: { x: 2, y: 2 },
    });

    setActivePreviewPatches([patch]);
    setActiveStroke(stroke);
    setActiveFloatingMove(move);

    expect(collectRenderOverlays()).toEqual([patch, stroke, move]);
  });

  it('finalizes active stroke via registered finalizer once and clears state', () => {
    const finalize = vi.fn(() => {
      setActiveStroke(null);
    });
    setActiveStrokeFinalizer(finalize);
    expect(hasActiveStroke()).toBe(true);

    expect(finalizeActiveStroke()).toBe(true);
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(hasActiveStroke()).toBe(false);
    expect(finalizeActiveStroke()).toBe(false);
  });
});

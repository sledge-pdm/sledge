import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projectSession } from '~/engine';
import { buildColorSelectionSource } from '~/features/selection/color_selection';
import { disposeFrascoRenderer, initFrascoRenderer } from '~/webgl/FrascoRenderer';
import { buildLayer, registerLayers, resetStore, setupWebGL } from '../../history/helpers';

describe('color selection source (e2e)', () => {
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    canvas = setupWebGL();

    const active = buildLayer('layer-active');
    const hidden = { ...buildLayer('layer-hidden'), enabled: false };
    const visible = buildLayer('layer-visible');

    resetStore([active, hidden, visible], { width: 1, height: 1 });
    projectSession.setActiveLayerId(active.id);

    registerLayers([active], 1, 1, new Uint8ClampedArray([0, 0, 0, 0]));
    registerLayers([hidden], 1, 1, new Uint8ClampedArray([255, 0, 0, 255]));
    registerLayers([visible], 1, 1, new Uint8ClampedArray([0, 255, 0, 255]));

    initFrascoRenderer(canvas, { width: 1, height: 1 });
  });

  afterEach(() => {
    disposeFrascoRenderer();
    canvas.remove();
  });

  it('uses the active layer for layer target', () => {
    const source = buildColorSelectionSource('layer');

    expect(source).toBeDefined();
    expect(Array.from(source!.buffer.slice(0, 4))).toEqual([0, 0, 0, 0]);
  });

  it('uses only visible composite layers for canvas target', () => {
    const source = buildColorSelectionSource('canvas');

    expect(source).toBeDefined();
    expect(Array.from(source!.buffer.slice(0, 4))).toEqual([0, 255, 0, 255]);
  });
});

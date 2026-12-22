import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { project } from '~/engine';
import { selectionManager } from '~/features/selection/SelectionManager';
import { FillTool } from '~/features/tools/behaviors/draw/fill/FillTool';
import { defaultInteractStore } from '~/stores/editor/InteractStore';
import { setInteractStore, setToolStore } from '~/stores/EditorStores';
import { disposeWebGLCanvas } from '../../../../../../support/e2e';
import { buildLayer, registerLayers, resetStore, setupWebGL } from '../../../../history/helpers';

const args = (x: number, y: number, presetName = 'default') => ({
  layerId: 'layer-1',
  rawPosition: { x, y },
  position: { x, y },
  color: [200, 10, 20, 255] as [number, number, number, number],
  presetName,
});

const readR = (x: number, y: number) => project.layers.readPixel('layer-1', x, y)?.[0] ?? 0;

const makeMask = (width: number, height: number, points: Array<{ x: number; y: number }>): Uint8Array => {
  const mask = new Uint8Array(width * height);
  for (const p of points) mask[p.y * width + p.x] = 1;
  return mask;
};

describe('FillTool (e2e)', () => {
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    canvas = setupWebGL();
    resetStore([buildLayer('layer-1')], { width: 3, height: 3 });
    project.history.clear();
    selectionManager.clearAll();
    setInteractStore({ ...defaultInteractStore, isPointerOnCanvas: true });
    setToolStore('presets', 'fill', 'options', 'default', {
      threshold: 0,
      selectionFillMode: 'inside',
    });
  });

  afterEach(() => {
    selectionManager.clearAll();
    project.history.clear();
    disposeWebGLCanvas();
    canvas.remove();
  });

  it('returns no-op when pointer is outside canvas', () => {
    registerLayers([buildLayer('layer-1')], 3, 3, new Uint8ClampedArray(3 * 3 * 4));
    setInteractStore('isPointerOnCanvas', false);
    const tool = new FillTool();

    const result = tool.onStart(args(1, 1));

    expect(result).toEqual({ shouldUpdate: false });
    expect(project.history.canUndo).toBe(false);
  });

  it('fills contiguous region and registers history when no selection exists', () => {
    const base = new Uint8ClampedArray(3 * 3 * 4);
    for (let i = 0; i < 9; i++) {
      const idx = i * 4;
      base[idx] = 1;
      base[idx + 1] = 1;
      base[idx + 2] = 1;
      base[idx + 3] = 255;
    }
    registerLayers([buildLayer('layer-1')], 3, 3, base);
    const tool = new FillTool();

    const result = tool.onStart(args(1, 1));

    expect(result).toEqual({ shouldUpdate: true });
    expect(readR(0, 0)).toBe(200);
    expect(readR(1, 1)).toBe(200);
    expect(readR(2, 2)).toBe(200);
    expect(project.history.canUndo).toBe(true);
  });

  it('applies area-fill only on selection mask when selectionFillMode is area', () => {
    registerLayers([buildLayer('layer-1')], 3, 3, new Uint8ClampedArray(3 * 3 * 4));
    selectionManager.setBack(
      makeMask(3, 3, [
        { x: 0, y: 0 },
        { x: 2, y: 2 },
      ])
    );
    setToolStore('presets', 'fill', 'options', 'default', {
      threshold: 0,
      selectionFillMode: 'area',
    });
    const tool = new FillTool();

    const result = tool.onStart(args(1, 1));

    expect(result).toEqual({ shouldUpdate: true });
    expect(readR(0, 0)).toBe(200);
    expect(readR(2, 2)).toBe(200);
    expect(readR(1, 1)).toBe(0);
    expect(project.history.canUndo).toBe(true);
  });

  it('applies inside-fill only to selected mask region', () => {
    const base = new Uint8ClampedArray(3 * 3 * 4);
    for (let i = 0; i < 9; i++) {
      base[i * 4] = 10;
      base[i * 4 + 1] = 10;
      base[i * 4 + 2] = 10;
      base[i * 4 + 3] = 255;
    }
    registerLayers([buildLayer('layer-1')], 3, 3, base);
    selectionManager.setBack(makeMask(3, 3, [{ x: 1, y: 1 }]));
    setToolStore('presets', 'fill', 'options', 'default', {
      threshold: 0,
      selectionFillMode: 'inside',
    });
    const tool = new FillTool();

    const result = tool.onStart(args(1, 1));

    expect(result).toEqual({ shouldUpdate: true });
    expect(readR(1, 1)).toBe(200);
    expect(readR(0, 0)).toBe(10);
    expect(readR(2, 2)).toBe(10);
  });

  it('ignores selection mask when selectionFillMode is ignore', () => {
    const base = new Uint8ClampedArray(3 * 3 * 4);
    for (let i = 0; i < 9; i++) {
      base[i * 4] = 5;
      base[i * 4 + 1] = 5;
      base[i * 4 + 2] = 5;
      base[i * 4 + 3] = 255;
    }
    registerLayers([buildLayer('layer-1')], 3, 3, base);
    selectionManager.setBack(makeMask(3, 3, [{ x: 0, y: 0 }]));
    setToolStore('presets', 'fill', 'options', 'default', {
      threshold: 0,
      selectionFillMode: 'ignore',
    });
    const tool = new FillTool();

    const result = tool.onStart(args(1, 1));

    expect(result).toEqual({ shouldUpdate: true });
    expect(readR(0, 0)).toBe(200);
    expect(readR(1, 1)).toBe(200);
    expect(readR(2, 2)).toBe(200);
  });

  it('returns no-op when preset is missing', () => {
    registerLayers([buildLayer('layer-1')], 3, 3, new Uint8ClampedArray(3 * 3 * 4));
    const tool = new FillTool();

    const start = tool.onStart(args(1, 1, 'missing'));
    const move = tool.onMove(args(1, 1));
    const end = tool.onEnd(args(1, 1));

    expect(start).toEqual({ shouldUpdate: false });
    expect(move).toEqual({ shouldUpdate: false });
    expect(end).toEqual({ shouldUpdate: false });
    expect(project.history.canUndo).toBe(false);
  });
});

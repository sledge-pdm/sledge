import { BlendMode, LayerType } from '@sledge-pdm/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { projectSession } from '~/engine';
import { changeCanvasSize } from '~/features/canvas/actions';
import { resizeBufferWithOrigins } from '~/features/canvas/service';
import { historyManager } from '~/features/history';
import { selectionManager } from '~/features/selection/SelectionManager';
import { defaultInteractStore } from '~/stores/editor/InteractStore';
import { interactStore, setInteractStore } from '~/stores/EditorStores';
import { projectStore } from '~/stores/RuntimeProjectStore';

const makeLayer = (id: string) => ({
  id,
  name: id,
  type: LayerType.Dot,
  enabled: true,
  opacity: 1,
  mode: BlendMode.normal,
  cutFreeze: false,
});

const makeBuffer = (width: number, height: number, seed: number) => {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    out[idx] = (seed + i) & 255;
    out[idx + 1] = (seed + i + 1) & 255;
    out[idx + 2] = (seed + i + 2) & 255;
    out[idx + 3] = 255;
  }
  return out;
};

describe('features/canvas/actions', () => {
  beforeEach(() => {
    projectSession.resetWithLayers(
      [
        { ...makeLayer('l1'), rgba: makeBuffer(8, 8, 10) },
        { ...makeLayer('l2'), rgba: makeBuffer(8, 8, 60) },
      ],
      { width: 8, height: 8 }
    );
    selectionManager.clearAll();
    historyManager.clearHistory();

    setInteractStore({
      ...defaultInteractStore,
      isCanvasSizeFrameMode: true,
      canvasSizeFrameOffset: { x: 2, y: 3 },
      canvasSizeFrameSize: { width: 4, height: 5 },
    });
  });

  it('returns false when size is invalid', () => {
    const ok = changeCanvasSize({ width: 0, height: 16 }, {});

    expect(ok).toBe(false);
    expect(projectStore.canvas.size).toEqual({ width: 8, height: 8 });
  });

  it('returns false when size/origin are effectively unchanged', () => {
    const ok = changeCanvasSize({ width: 8, height: 8 }, {});

    expect(ok).toBe(false);
  });

  it('resizes buffers and registers history by default', () => {
    const oldL2 = projectSession.exportLayerRgbaSync('l2');

    const ok = changeCanvasSize(
      { width: 10, height: 9 },
      {
        srcOrigin: { x: 1, y: 2 },
        destOrigin: { x: 3, y: 4 },
      }
    );

    expect(ok).toBe(true);
    expect(projectStore.canvas.size).toEqual({ width: 10, height: 9 });

    const expectedL2 = resizeBufferWithOrigins(oldL2, { width: 8, height: 8 }, { width: 10, height: 9 }, { x: 1, y: 2 }, { x: 3, y: 4 });
    const actualL2 = projectSession.exportLayerRgbaSync('l2');
    expect(Array.from(actualL2)).toEqual(Array.from(expectedL2));

    expect(historyManager.canUndo()).toBe(true);
    expect(interactStore.isCanvasSizeFrameMode).toBe(false);
    expect(interactStore.canvasSizeFrameOffset).toEqual({ x: 0, y: 0 });
    expect(interactStore.canvasSizeFrameSize).toEqual({ width: 0, height: 0 });

    historyManager.undo();
    expect(projectStore.canvas.size).toEqual({ width: 8, height: 8 });
    expect(Array.from(projectSession.exportLayerRgbaSync('l2'))).toEqual(Array.from(oldL2));
  });

  it('skips history registration when register is false', () => {
    const ok = changeCanvasSize({ width: 10, height: 9 }, { register: false });

    expect(ok).toBe(true);
    expect(historyManager.canUndo()).toBe(false);
  });
});

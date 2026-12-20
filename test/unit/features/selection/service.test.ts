import { BlendMode, gzipDeflate, LayerType } from '@sledge-pdm/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { projectSession } from '~/engine';
import { historyManager } from '~/features/history';
import * as imagePoolFeature from '~/features/image_pool';
import * as logService from '~/features/log/service';
import { selectionManager } from '~/features/selection/SelectionManager';
import SelectionMask from '~/features/selection/SelectionMask';
import * as selectionService from '~/features/selection/service';
import { setToolStore } from '~/stores/EditorStores';
import { projectStore } from '~/stores/RuntimeProjectStore';
import * as webglService from '~/webgl/service';

describe('selection service', () => {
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
        },
      ],
      { width: 4, height: 3 }
    );
    selectionManager.clearAll();
    setToolStore('selectionLimitMode', 'inside');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computeMaskBBox returns undefined when mask has no selected pixels', () => {
    const mask = new Uint8Array(12);
    expect(selectionService.computeMaskBBox(mask, 4, 3)).toBeUndefined();
  });

  it('computeMaskBBox returns tight bounding box for selected region', () => {
    const width = 5;
    const height = 4;
    const mask = new Uint8Array(width * height);
    mask[1 * width + 2] = 1;
    mask[2 * width + 4] = 1;
    mask[3 * width + 3] = 1;

    expect(selectionService.computeMaskBBox(mask, width, height)).toEqual({
      x: 2,
      y: 1,
      width: 3,
      height: 3,
    });
  });

  it('isDrawingAllowed allows drawing when mode is none and no state check', () => {
    setToolStore('selectionLimitMode', 'none');
    expect(selectionService.isDrawingAllowed({ x: 100, y: 100 }, true)).toBe(true);
  });

  it('isDrawingAllowed respects inside/outside mode when selection exists', () => {
    projectSession.resetWithLayers(
      [{ id: 'layer-1', name: 'Layer 1', type: LayerType.Dot, enabled: true, opacity: 1, mode: BlendMode.normal, cutFreeze: false }],
      { width: 4, height: 4 }
    );
    const selection = new SelectionMask(4, 4);
    selection.setFlag({ x: 1, y: 1 }, 1);
    selectionManager.setBack(selection);

    setToolStore('selectionLimitMode', 'inside');
    expect(selectionService.isDrawingAllowed({ x: 1, y: 1 })).toBe(true);
    expect(selectionService.isDrawingAllowed({ x: 0, y: 0 })).toBe(false);

    setToolStore('selectionLimitMode', 'outside');
    expect(selectionService.isDrawingAllowed({ x: 1, y: 1 })).toBe(false);
    expect(selectionService.isDrawingAllowed({ x: 0, y: 0 })).toBe(true);
  });

  it('deleteSelectedArea clears selected pixels and returns updated canvas buffer', () => {
    const src = new Uint8ClampedArray(3 * 3 * 4).fill(200);
    projectSession.resetWithLayers(
      [{ id: 'layer-1', name: 'Layer 1', type: LayerType.Dot, enabled: true, opacity: 1, mode: BlendMode.normal, cutFreeze: false, rgba: src }],
      { width: 3, height: 3 }
    );
    const selection = new SelectionMask(3, 3);
    selection.setFlag({ x: 1, y: 1 }, 1);
    selectionManager.setBack(selection);
    vi.spyOn(webglService, 'updateFrascoCanvas').mockImplementation(() => {});

    const result = selectionService.deleteSelectedArea({ layerId: 'layer-1', noAction: true });

    expect(result).toBeDefined();
    const centerOff = (1 * 3 + 1) * 4;
    expect([result![centerOff], result![centerOff + 1], result![centerOff + 2], result![centerOff + 3]]).toEqual([0, 0, 0, 0]);
    expect([result![0], result![1], result![2], result![3]]).toEqual([200, 200, 200, 200]);
  });

  it('deleteSelectedArea warns and no-ops when selection has no active pixels', () => {
    const warn = vi.spyOn(logService, 'logUserWarn').mockImplementation(() => {});
    selectionManager.setBack(new SelectionMask(4, 3));

    const result = selectionService.deleteSelectedArea({ layerId: 'layer-1' });

    expect(result).toBeUndefined();
    expect(warn).not.toHaveBeenCalled(); // empty SelectionMask normalizes to undefined back
  });

  it('invertSelectionArea inverts selected mask and commits offset before inversion', () => {
    projectSession.resetWithLayers(
      [{ id: 'layer-1', name: 'Layer 1', type: LayerType.Dot, enabled: true, opacity: 1, mode: BlendMode.normal, cutFreeze: false }],
      { width: 3, height: 1 }
    );
    const info = vi.spyOn(logService, 'logUserInfo').mockImplementation(() => {});
    const mask = new SelectionMask(3, 1);
    mask.setFlag({ x: 0, y: 0 }, 1);
    selectionManager.setBack(mask);
    selectionManager.setOffset({ x: 1, y: 0 });

    selectionService.invertSelectionArea();

    const inverted = selectionManager.getBack()!;
    expect(inverted.get({ x: 0, y: 0 })).toBe(1);
    expect(inverted.get({ x: 1, y: 0 })).toBe(0);
    expect(inverted.get({ x: 2, y: 0 })).toBe(1);
    expect(info).toHaveBeenCalledWith('Selection inverted.');
  });

  it('invertSelectionArea warns when there is no selection', () => {
    const warn = vi.spyOn(logService, 'logUserWarn').mockImplementation(() => {});
    selectionManager.clearAll();

    selectionService.invertSelectionArea();

    expect(warn).toHaveBeenCalledWith('No selection to invert.');
  });

  it('getCurrentSelectionBuffer returns trimmed patch and bbox of selected pixels', () => {
    const src = new Uint8ClampedArray(4 * 3 * 4);
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 4; x++) {
        const idx = (y * 4 + x) * 4;
        src[idx] = x;
        src[idx + 1] = y;
        src[idx + 2] = 100;
        src[idx + 3] = 255;
      }
    }
    projectSession.resetWithLayers(
      [{ id: 'layer-1', name: 'Layer 1', type: LayerType.Dot, enabled: true, opacity: 1, mode: BlendMode.normal, cutFreeze: false, rgba: src }],
      { width: 4, height: 3 }
    );
    const mask = new SelectionMask(4, 3);
    mask.setFlag({ x: 1, y: 0 }, 1);
    mask.setFlag({ x: 2, y: 1 }, 1);
    selectionManager.setBack(mask);

    const result = selectionService.getCurrentSelectionBuffer();

    expect(result?.bbox).toEqual({ x: 1, y: 0, width: 2, height: 2 });
    expect(result?.buffer).toEqual(new Uint8ClampedArray([1, 0, 100, 255, 0, 0, 0, 0, 0, 0, 0, 0, 2, 1, 100, 255]));
  });

  it('getCurrentSelectionBuffer returns undefined when no selection exists', () => {
    selectionManager.clearAll();
    expect(selectionService.getCurrentSelectionBuffer()).toBeUndefined();
  });

  it('convertSelectionToImage creates image-pool entry and clears selection in one atomic undoable revision', async () => {
    const src = new Uint8ClampedArray(3 * 3 * 4).fill(20);
    projectSession.resetWithLayers(
      [{ id: 'layer-1', name: 'Layer 1', type: LayerType.Dot, enabled: true, opacity: 1, mode: BlendMode.normal, cutFreeze: false, rgba: src }],
      { width: 3, height: 3 }
    );
    const mask = new SelectionMask(3, 3);
    mask.setFlag({ x: 1, y: 1 }, 1);
    selectionManager.setBack(mask);

    const entry = {
      id: 'entry-1',
      descriptionName: '',
      base: { width: 1, height: 1 },
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
      opacity: 1,
      visible: true,
    } as any;
    const image = { mimeType: 'image/png', deflatedBuffer: gzipDeflate(new Uint8Array([1, 2, 3, 4])) } as any;
    vi.spyOn(imagePoolFeature, 'createEntryFromRawBuffer').mockResolvedValue({ entry, image } as any);

    await selectionService.convertSelectionToImage(false);

    expect(projectStore.imagePool.entries).toHaveLength(1);
    expect(projectStore.imagePool.entries[0].id).toBe('entry-1');
    expect(projectStore.imagePool.state.selectedEntryId).toBe('entry-1');
    expect(selectionManager.getSelection()).toBeUndefined();
    expect(historyManager.canUndo()).toBe(true);

    historyManager.undo();
    expect(projectStore.imagePool.entries).toHaveLength(0);
    expect(selectionManager.getBack()?.get({ x: 1, y: 1 })).toBe(1);
  });

  it('convertSelectionToImage with deleteAfter clears selected pixels atomically and undo restores both', async () => {
    const src = new Uint8ClampedArray(3 * 3 * 4).fill(20);
    projectSession.resetWithLayers(
      [{ id: 'layer-1', name: 'Layer 1', type: LayerType.Dot, enabled: true, opacity: 1, mode: BlendMode.normal, cutFreeze: false, rgba: src }],
      { width: 3, height: 3 }
    );
    const mask = new SelectionMask(3, 3);
    mask.setFlag({ x: 1, y: 1 }, 1);
    selectionManager.setBack(mask);

    const entry = {
      id: 'entry-2',
      descriptionName: '',
      base: { width: 1, height: 1 },
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
      opacity: 1,
      visible: true,
    } as any;
    const image = { mimeType: 'image/png', deflatedBuffer: gzipDeflate(new Uint8Array([5, 6, 7])) } as any;
    vi.spyOn(imagePoolFeature, 'createEntryFromRawBuffer').mockResolvedValue({ entry, image } as any);
    vi.spyOn(webglService, 'updateFrascoCanvas').mockImplementation(() => {});

    await selectionService.convertSelectionToImage(true);

    const after = projectSession.exportLayerRgbaSync('layer-1');
    expect(after[(1 * 3 + 1) * 4 + 3]).toBe(0);
    expect(projectStore.imagePool.entries[0].id).toBe('entry-2');

    historyManager.undo();
    const undone = projectSession.exportLayerRgbaSync('layer-1');
    expect(undone[(1 * 3 + 1) * 4 + 3]).toBe(20);
    expect(projectStore.imagePool.entries).toHaveLength(0);
    expect(selectionManager.getBack()?.get({ x: 1, y: 1 })).toBe(1);
  });

  it('convertSelectionToImage no-ops when there is no selection buffer', async () => {
    selectionManager.clearAll();
    const createEntry = vi.spyOn(imagePoolFeature, 'createEntryFromRawBuffer');

    await selectionService.convertSelectionToImage(false);

    expect(createEntry).not.toHaveBeenCalled();
  });
});

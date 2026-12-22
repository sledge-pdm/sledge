import { BlendMode } from '@sledge-pdm/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { project } from '~/engine';
import * as imagesService from '~/features/images/service';
import * as logService from '~/features/log/service';
import { selectionManager } from '~/features/selection/SelectionManager';
import * as selectionService from '~/features/selection/service';

const makeMask = (width: number, height: number, points: Array<{ x: number; y: number }>): Uint8Array => {
  const mask = new Uint8Array(width * height);
  for (const p of points) mask[p.y * width + p.x] = 1;
  return mask;
};

describe('selection service', () => {
  beforeEach(() => {
    project.io.resetWithLayers(
      [
        {
          id: 'layer-1',
          name: 'Layer 1',
          visible: true,
          opacity: 1,
          blendMode: BlendMode.normal,
        },
      ],
      { width: 4, height: 3 }
    );
    selectionManager.clearAll();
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
    const mask = makeMask(width, height, [
      { x: 2, y: 1 },
      { x: 4, y: 2 },
      { x: 3, y: 3 },
    ]);

    expect(selectionService.computeMaskBBox(mask, width, height)).toEqual({
      x: 2,
      y: 1,
      width: 3,
      height: 3,
    });
  });

  it('deleteSelectedArea clears selected pixels on target layer', () => {
    const src = new Uint8ClampedArray(3 * 3 * 4).fill(200);
    project.io.resetWithLayers([{ id: 'layer-1', name: 'Layer 1', visible: true, opacity: 1, blendMode: BlendMode.normal, rgba: src }], {
      width: 3,
      height: 3,
    });
    selectionManager.setBack(makeMask(3, 3, [{ x: 1, y: 1 }]));

    selectionService.deleteSelectedArea({ layerId: 'layer-1', noAction: true });

    const after = project.layers.readRgba('layer-1');
    const centerOff = (1 * 3 + 1) * 4;
    expect([after[centerOff], after[centerOff + 1], after[centerOff + 2], after[centerOff + 3]]).toEqual([0, 0, 0, 0]);
    expect([after[0], after[1], after[2], after[3]]).toEqual([200, 200, 200, 200]);
  });

  it('deleteSelectedArea no-ops when selection has no active pixels', () => {
    const warn = vi.spyOn(logService, 'logUserWarn').mockImplementation(() => {});
    selectionManager.setBack(new Uint8Array(4 * 3));

    selectionService.deleteSelectedArea({ layerId: 'layer-1' });

    expect(warn).not.toHaveBeenCalled();
  });

  it('invertSelectionArea inverts selected mask and commits offset before inversion', () => {
    project.io.resetWithLayers([{ id: 'layer-1', name: 'Layer 1', visible: true, opacity: 1, blendMode: BlendMode.normal }], {
      width: 3,
      height: 1,
    });
    const info = vi.spyOn(logService, 'logUserInfo').mockImplementation(() => {});
    selectionManager.setBack(makeMask(3, 1, [{ x: 0, y: 0 }]));
    selectionManager.setOffset({ x: 1, y: 0 });

    selectionService.invertSelectionArea();

    const inverted = selectionManager.getBack()!;
    expect(inverted[0]).toBe(1);
    expect(inverted[1]).toBe(0);
    expect(inverted[2]).toBe(1);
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
    project.io.resetWithLayers([{ id: 'layer-1', name: 'Layer 1', visible: true, opacity: 1, blendMode: BlendMode.normal, rgba: src }], {
      width: 4,
      height: 3,
    });
    selectionManager.setBack(
      makeMask(4, 3, [
        { x: 1, y: 0 },
        { x: 2, y: 1 },
      ])
    );

    const result = selectionService.getCurrentSelectionBuffer();

    expect(result?.bbox).toEqual({ x: 1, y: 0, width: 2, height: 2 });
    expect(result?.buffer).toEqual(new Uint8ClampedArray([1, 0, 100, 255, 0, 0, 0, 0, 0, 0, 0, 0, 2, 1, 100, 255]));
  });

  it('getCurrentSelectionBuffer returns undefined when no selection exists', () => {
    selectionManager.clearAll();
    expect(selectionService.getCurrentSelectionBuffer()).toBeUndefined();
  });

  it('convertSelectionToImage creates image item and clears selection in one atomic undoable revision', async () => {
    const src = new Uint8ClampedArray(3 * 3 * 4).fill(20);
    project.io.resetWithLayers([{ id: 'layer-1', name: 'Layer 1', visible: true, opacity: 1, blendMode: BlendMode.normal, rgba: src }], {
      width: 3,
      height: 3,
    });
    selectionManager.setBack(makeMask(3, 3, [{ x: 1, y: 1 }]));

    vi.spyOn(imagesService, 'createImagePayloadFromRawBuffer').mockResolvedValue({
      id: 'entry-1',
      bytes: new Uint8Array([1, 2, 3, 4]),
      mimeType: 'image/png',
      base: { width: 1, height: 1 },
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
      opacity: 1,
      visible: true,
    });

    await selectionService.convertSelectionToImage(false);

    expect(project.images.items).toHaveLength(1);
    expect(project.images.items[0].id).toBe('entry-1');
    expect(project.images.selectedId).toBe('entry-1');
    expect(selectionManager.getSelection()).toBeUndefined();
    expect(project.history.canUndo).toBe(true);

    project.history.undo();
    expect(project.images.items).toHaveLength(0);
    expect(selectionManager.getBack()?.[1 * 3 + 1]).toBe(1);
  });

  it('convertSelectionToImage with deleteAfter clears selected pixels atomically and undo restores both', async () => {
    const src = new Uint8ClampedArray(3 * 3 * 4).fill(20);
    project.io.resetWithLayers([{ id: 'layer-1', name: 'Layer 1', visible: true, opacity: 1, blendMode: BlendMode.normal, rgba: src }], {
      width: 3,
      height: 3,
    });
    selectionManager.setBack(makeMask(3, 3, [{ x: 1, y: 1 }]));

    vi.spyOn(imagesService, 'createImagePayloadFromRawBuffer').mockResolvedValue({
      id: 'entry-2',
      bytes: new Uint8Array([5, 6, 7]),
      mimeType: 'image/png',
      base: { width: 1, height: 1 },
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
      opacity: 1,
      visible: true,
    });

    await selectionService.convertSelectionToImage(true);

    const after = project.layers.readRgba('layer-1');
    expect(after[(1 * 3 + 1) * 4 + 3]).toBe(0);
    expect(project.images.items[0].id).toBe('entry-2');

    project.history.undo();
    const undone = project.layers.readRgba('layer-1');
    expect(undone[(1 * 3 + 1) * 4 + 3]).toBe(20);
    expect(project.images.items).toHaveLength(0);
    expect(selectionManager.getBack()?.[1 * 3 + 1]).toBe(1);
  });

  it('convertSelectionToImage no-ops when there is no selection buffer', async () => {
    selectionManager.clearAll();
    const createPayload = vi.spyOn(imagesService, 'createImagePayloadFromRawBuffer');

    await selectionService.convertSelectionToImage(false);

    expect(createPayload).not.toHaveBeenCalled();
  });
});

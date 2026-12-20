import { gzipDeflate } from '@sledge-pdm/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { projectSession } from '~/engine';
import { historyManager } from '~/features/history';
import { projectStore } from '~/stores/RuntimeProjectStore';

const mocks = vi.hoisted(() => ({
  logUserInfo: vi.fn(),
  createEntryFromRawBuffer: vi.fn(),
  removeImagePoolBlobUrl: vi.fn(),
  clearImagePoolBlobUrls: vi.fn(),
}));

vi.mock('~/features/log/service', () => ({
  logSystemError: vi.fn(),
  logUserInfo: mocks.logUserInfo,
}));

vi.mock('~/features/image_pool/blobManager', () => ({
  removeImagePoolBlobUrl: mocks.removeImagePoolBlobUrl,
  clearImagePoolBlobUrls: mocks.clearImagePoolBlobUrls,
}));

vi.mock('~/features/image_pool/service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/features/image_pool/service')>();
  return {
    ...actual,
    createEntryFromRawBuffer: mocks.createEntryFromRawBuffer,
  };
});

import { addImagesFromRawBuffer, insertEntry, removeEntry, updateEntryPartial } from '~/features/image_pool/actions';
import { imagePoolImages } from '~/features/image_pool/imageStore';

const createEntry = (id: string) =>
  ({
    id,
    base: { width: 2, height: 2 },
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
    opacity: 1,
    visible: true,
    descriptionName: id,
  }) as any;

const createImage = () =>
  ({
    mimeType: 'image/png',
    deflatedBuffer: gzipDeflate(new Uint8Array([1, 2, 3, 4])),
  }) as any;

describe('image_pool actions', () => {
  beforeEach(() => {
    projectSession.initNewProject({ width: 16, height: 16 });
    historyManager.clearHistory();

    mocks.logUserInfo.mockReset();
    mocks.createEntryFromRawBuffer.mockReset();
    mocks.removeImagePoolBlobUrl.mockReset();
    mocks.clearImagePoolBlobUrls.mockReset();
  });

  it('insertEntry upserts entry and registers history by default', () => {
    const entry = createEntry('e1');
    const image = createImage();

    insertEntry(entry, image);

    expect(projectStore.imagePool.entries.map((e) => e.id)).toEqual(['e1']);
    expect(imagePoolImages().get('e1')?.mimeType).toBe('image/png');
    expect(historyManager.canUndo()).toBe(true);

    historyManager.undo();
    expect(projectStore.imagePool.entries).toHaveLength(0);
    historyManager.redo();
    expect(projectStore.imagePool.entries.map((e) => e.id)).toEqual(['e1']);
  });

  it('updateEntryPartial mutates entry and registers history when values changed', () => {
    insertEntry(createEntry('e1'), createImage(), { register: false });

    updateEntryPartial('e1', { visible: false }, { register: true });

    expect(historyManager.canUndo()).toBe(true);
    expect(projectStore.imagePool.entries[0].visible).toBe(false);
  });

  it('updateEntryPartial skips history when register is false or entry does not exist', () => {
    insertEntry(createEntry('e1'), createImage(), { register: false });

    updateEntryPartial('e1', { visible: false }, { register: false });
    updateEntryPartial('missing', { visible: false }, { register: true });

    expect(historyManager.canUndo()).toBe(false);
  });

  it('removeEntry updates selectedEntryId to previous entry and removes stored image', () => {
    insertEntry(createEntry('e1'), createImage(), { register: false });
    insertEntry(createEntry('e2'), createImage(), { register: false });
    projectSession.setSelectedImageEntryId('e2');

    removeEntry('e2');

    expect(imagePoolImages().has('e2')).toBe(false);
    expect(imagePoolImages().has('e1')).toBe(true);
    expect(projectStore.imagePool.state.selectedEntryId).toBe('e1');
    expect(mocks.removeImagePoolBlobUrl).toHaveBeenCalledWith('e2');
    expect(historyManager.canUndo()).toBe(true);
  });

  it('addImagesFromRawBuffer creates image entry and inserts into pool', async () => {
    const entry = createEntry('raw1');
    const image = createImage();
    mocks.createEntryFromRawBuffer.mockResolvedValue({ entry, image });

    await addImagesFromRawBuffer(new Uint8Array(4), 1, 1, false);

    expect(mocks.createEntryFromRawBuffer).toHaveBeenCalledWith(new Uint8Array(4), 1, 1, false);
    expect(imagePoolImages().get('raw1')?.mimeType).toBe('image/png');
    expect(mocks.logUserInfo).toHaveBeenCalledWith('Image added to image pool.');
  });
});

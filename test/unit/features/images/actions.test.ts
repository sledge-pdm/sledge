import type { ImageAddInput } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { project } from '~/engine';
import { historyManager } from '~/features/history';
import { projectStore } from '~/stores/RuntimeProjectStore';

const mocks = vi.hoisted(() => ({
  logUserInfo: vi.fn(),
  createImagePayloadFromRawBuffer: vi.fn(),
  removeImageBlobUrl: vi.fn(),
  clearImageBlobUrls: vi.fn(),
}));

vi.mock('~/features/log/service', () => ({
  logSystemError: vi.fn(),
  logUserInfo: mocks.logUserInfo,
}));

vi.mock('~/features/images/blobManager', () => ({
  removeImageBlobUrl: mocks.removeImageBlobUrl,
  clearImageBlobUrls: mocks.clearImageBlobUrls,
}));

vi.mock('~/features/images/service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/features/images/service')>();
  return {
    ...actual,
    createImagePayloadFromRawBuffer: mocks.createImagePayloadFromRawBuffer,
  };
});

import { insertImage, removeImage, updateImage } from '~/features/images/actions';
import { addImagesFromRawBuffer } from '~/features/images/importActions';

const createPayload = (id: string): ImageAddInput => ({
  id,
  name: id,
  bytes: new Uint8Array([1, 2, 3, 4]),
  mimeType: 'image/png',
  base: { width: 2, height: 2 },
  transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
  opacity: 1,
  visible: true,
});

describe('images actions', () => {
  beforeEach(() => {
    project.io.initNew({ width: 16, height: 16 });
    historyManager.clearHistory();

    mocks.logUserInfo.mockReset();
    mocks.createImagePayloadFromRawBuffer.mockReset();
    mocks.removeImageBlobUrl.mockReset();
    mocks.clearImageBlobUrls.mockReset();
  });

  it('insertImage inserts image item and registers history by default', () => {
    insertImage(createPayload('e1'));

    expect(projectStore.images.items.map((e) => e.id)).toEqual(['e1']);
    expect(project.images.getBytes('e1')?.mimeType).toBe('image/png');
    expect(historyManager.canUndo()).toBe(true);

    historyManager.undo();
    expect(projectStore.images.items).toHaveLength(0);
    historyManager.redo();
    expect(projectStore.images.items.map((e) => e.id)).toEqual(['e1']);
  });

  it('updateImage mutates item, supports replaceRevisionId, and registers history when values changed', () => {
    insertImage(createPayload('e1'), { register: false });

    const rev1 = updateImage('e1', { opacity: 0.6 }, { register: true });
    expect(rev1).toBeDefined();
    expect(historyManager.getUndoStack()).toHaveLength(1);

    updateImage('e1', { opacity: 0.2 }, { register: true, replaceRevisionId: rev1 });
    expect(historyManager.getUndoStack()).toHaveLength(1);
    expect(projectStore.images.items[0].opacity).toBe(0.2);
  });

  it('updateImage skips history when register is false or item does not exist', () => {
    insertImage(createPayload('e1'), { register: false });

    updateImage('e1', { visible: false }, { register: false });
    updateImage('missing', { visible: false }, { register: true });

    expect(historyManager.canUndo()).toBe(false);
  });

  it('removeImage updates selectedId and removes stored image', () => {
    insertImage(createPayload('e1'), { register: false });
    insertImage(createPayload('e2'), { register: false });
    project.images.setSelected('e2');

    removeImage('e2');

    expect(project.images.get('e2')).toBeUndefined();
    expect(project.images.get('e1')).toBeDefined();
    expect(projectStore.images.selectedId).toBe('e1');
    expect(mocks.removeImageBlobUrl).toHaveBeenCalledWith('e2');
    expect(historyManager.canUndo()).toBe(true);
  });

  it('addImagesFromRawBuffer creates image payload and inserts into project', async () => {
    mocks.createImagePayloadFromRawBuffer.mockResolvedValue(createPayload('raw1'));

    await addImagesFromRawBuffer(new Uint8Array(4), 1, 1, false);

    expect(mocks.createImagePayloadFromRawBuffer).toHaveBeenCalledWith(new Uint8Array(4), 1, 1, false);
    expect(project.images.getBytes('raw1')?.mimeType).toBe('image/png');
    expect(mocks.logUserInfo).toHaveBeenCalledWith('Image added.');
  });
});

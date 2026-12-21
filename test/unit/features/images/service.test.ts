import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { project } from '~/engine';
import { cloneImageItem, createImagePayloadFromFile, createImagePayloadFromRawBuffer, getImageItem, selectImage } from '~/features/images/service';

class ImageDataStub {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
}

describe('images service', () => {
  const originalImageData = (globalThis as any).ImageData;

  beforeAll(() => {
    (globalThis as any).ImageData = ImageDataStub;
  });

  afterAll(() => {
    (globalThis as any).ImageData = originalImageData;
  });

  beforeEach(() => {
    project.io.resetEmpty({ width: 4, height: 4 });
  });

  it('cloneImageItem creates deep copy for nested objects', () => {
    const source = {
      id: 'e1',
      blobId: 'blob:1',
      mimeType: 'image/png' as const,
      base: { width: 10, height: 20 },
      transform: { x: 1, y: 2, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
      opacity: 1,
      visible: true,
      name: 'name',
    };
    const cloned = cloneImageItem(source);

    (cloned.base as { width: number }).width = 99;
    (cloned.transform as { x: number }).x = 100;

    expect(source.base.width).toBe(10);
    expect(source.transform.x).toBe(1);
  });

  it('createImagePayloadFromRawBuffer keeps scale 1 when image fits canvas', async () => {
    const raw = new Uint8Array(2 * 2 * 4);
    const payload = await createImagePayloadFromRawBuffer(raw, 2, 2, false);

    expect(payload.base).toEqual({ width: 2, height: 2 });
    expect(payload.transform.scaleX).toBe(1);
    expect(payload.transform.scaleY).toBe(1);
    expect(payload.mimeType).toBe('image/png');
  });

  it('createImagePayloadFromRawBuffer auto-fits oversized images even when forceFit is false', async () => {
    const raw = new Uint8Array(8 * 4 * 4);
    const payload = await createImagePayloadFromRawBuffer(raw, 8, 4, false);

    expect(payload.transform.scaleX).toBe(0.5);
    expect(payload.transform.scaleY).toBe(0.5);
  });

  it('createImagePayloadFromRawBuffer applies forceFit scaling to smaller images', async () => {
    project.io.resetEmpty({ width: 6, height: 10 });
    const raw = new Uint8Array(2 * 2 * 4);
    const payload = await createImagePayloadFromRawBuffer(raw, 2, 2, true);

    expect(payload.transform.scaleX).toBe(3);
    expect(payload.transform.scaleY).toBe(3);
  });

  it('createImagePayloadFromFile normalizes mime type and preserves filename', async () => {
    const createImageBitmapMock = vi.fn(async () => ({
      width: 3,
      height: 2,
      close: vi.fn(),
    }));
    const originalCreateImageBitmap = (globalThis as any).createImageBitmap;
    (globalThis as any).createImageBitmap = createImageBitmapMock;

    try {
      const file = new File([new Uint8Array([1, 2, 3])], 'photo.jpg', { type: 'image/jpg' });
      const payload = await createImagePayloadFromFile(file);

      expect(payload.base).toEqual({ width: 3, height: 2 });
      expect(payload.name).toBe('photo.jpg');
      expect(payload.mimeType).toBe('image/jpeg');
      expect(createImageBitmapMock).toHaveBeenCalledTimes(1);
    } finally {
      (globalThis as any).createImageBitmap = originalCreateImageBitmap;
    }
  });

  it('selectImage and getImageItem reflect project images state', () => {
    project.images.add(
      {
        id: 'img-a',
        bytes: new Uint8Array([1]),
        mimeType: 'image/png',
        base: { width: 1, height: 1 },
        transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
        opacity: 1,
        visible: true,
      },
      { register: false }
    );
    selectImage('img-a');

    expect(getImageItem('img-a')?.id).toBe('img-a');
    expect(project.images.selectedId).toBe('img-a');
  });
});

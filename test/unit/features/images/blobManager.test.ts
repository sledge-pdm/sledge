import { beforeEach, describe, expect, it, vi } from 'vitest';
import { project } from '~/engine';
import { clearImageBlobUrls, getImageBlobUrl } from '~/features/images/blobManager';

const addSampleImage = (id: string, bytes: Uint8Array) => {
  project.images.add(
    {
      id,
      bytes,
      mimeType: 'image/png',
      base: { width: 1, height: 1 },
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
    },
    { register: false }
  );
};

describe('images blobManager', () => {
  beforeEach(() => {
    project.io.resetEmpty({ width: 4, height: 4 });
    clearImageBlobUrls();
  });

  it('caches blob url per blobId and reuses existing value', () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:cached');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    try {
      addSampleImage('e1', new Uint8Array([1, 2, 3]));

      const first = getImageBlobUrl('e1');
      const second = getImageBlobUrl('e1');

      expect(first).toBe('blob:cached');
      expect(second).toBe('blob:cached');
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).not.toHaveBeenCalled();
    } finally {
      createObjectURL.mockRestore();
      revokeObjectURL.mockRestore();
    }
  });

  it('revokes cached url automatically when image is removed from project', () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    try {
      addSampleImage('e1', new Uint8Array([7, 8, 9]));
      const first = getImageBlobUrl('e1');
      expect(first).toBe('blob:first');

      project.images.remove('e1', { register: false });
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:first');
      expect(getImageBlobUrl('e1')).toBeUndefined();

      addSampleImage('e1', new Uint8Array([7, 8, 9]));
      expect(getImageBlobUrl('e1')).toBe('blob:second');
    } finally {
      createObjectURL.mockRestore();
      revokeObjectURL.mockRestore();
    }
  });

  it('clearImageBlobUrls revokes all cached urls', () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:a').mockReturnValueOnce('blob:b');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    try {
      addSampleImage('e1', new Uint8Array([1]));
      addSampleImage('e2', new Uint8Array([2]));
      getImageBlobUrl('e1');
      getImageBlobUrl('e2');

      clearImageBlobUrls();

      expect(revokeObjectURL).toHaveBeenCalledWith('blob:a');
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:b');
    } finally {
      createObjectURL.mockRestore();
      revokeObjectURL.mockRestore();
    }
  });
});

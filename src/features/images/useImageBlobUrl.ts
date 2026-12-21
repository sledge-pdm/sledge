import { Accessor, createMemo } from 'solid-js';
import { getImageBlobUrl } from './blobManager';

export const useImageBlobUrl = (getImageId: Accessor<string | undefined>) =>
  createMemo<string>(() => {
    const id = getImageId();
    if (!id) return '';
    return getImageBlobUrl(id) ?? '';
  });

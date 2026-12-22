import { Accessor, createMemo } from 'solid-js';
import { imagesRev } from '~/engine';
import { getImageBlobUrl } from './blobManager';

export const useImageBlobUrl = (getImageId: Accessor<string | undefined>) =>
  createMemo<string>(() => {
    imagesRev();
    const id = getImageId();
    if (!id) return '';
    return getImageBlobUrl(id) ?? '';
  });

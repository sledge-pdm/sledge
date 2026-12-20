import { ImagePoolImage } from '@sledge-pdm/core';
import { createSignal } from 'solid-js';
import { projectSession } from '~/engine';
import { clearImagePoolBlobUrls, removeImagePoolBlobUrl } from './blobManager';

export const [imagePoolImages, setImagePoolImages] = createSignal<Map<string, ImagePoolImage>>(new Map());

projectSession.subscribe((ev) => {
  if (ev.kind === 'load') {
    clearImagePoolBlobUrls();
    setImagePoolImages(projectSession.getCoreImagePoolImages());
    return;
  }
  if (ev.imagePoolChanged || ev.kind === 'undo' || ev.kind === 'redo') {
    const prev = imagePoolImages();
    const next = projectSession.getCoreImagePoolImages();
    for (const oldId of prev.keys()) {
      if (!next.has(oldId)) {
        removeImagePoolBlobUrl(oldId);
      }
    }
    setImagePoolImages(next);
  }
});

export const getImagePoolImage = (entryId: string): ImagePoolImage | undefined => imagePoolImages().get(entryId);

export const setImagePoolImage = (entryId: string, image: ImagePoolImage) => {
  const next = new Map(imagePoolImages());
  next.set(entryId, image);
  setImagePoolImages(next);
};

export const removeImagePoolImage = (entryId: string) => {
  const next = new Map(imagePoolImages());
  next.delete(entryId);
  setImagePoolImages(next);
};

import { createSignal } from 'solid-js';
import { project } from '~/engine';

const [imageBlobUrls, setImageBlobUrls] = createSignal<Map<string, string>>(new Map());

export const getImageBlobUrl = (imageId: string): string | undefined => {
  const current = imageBlobUrls();
  const existing = current.get(imageId);
  if (existing) return existing;

  const data = project.images.getBytes(imageId);
  if (!data) return undefined;

  const url = URL.createObjectURL(new Blob([data.bytes.slice()], { type: data.mimeType }));
  const next = new Map(current);
  next.set(imageId, url);
  setImageBlobUrls(next);
  return url;
};

export const removeImageBlobUrl = (imageId: string) => {
  const current = imageBlobUrls();
  const url = current.get(imageId);
  if (!url) return;
  URL.revokeObjectURL(url);
  const next = new Map(current);
  next.delete(imageId);
  setImageBlobUrls(next);
};

export const clearImageBlobUrls = () => {
  imageBlobUrls().forEach((url) => URL.revokeObjectURL(url));
  setImageBlobUrls(new Map());
};

project.subscribe((ev) => {
  if (ev.kind === 'load') {
    clearImageBlobUrls();
    return;
  }
  if (ev.imagesChanged || ev.kind === 'undo' || ev.kind === 'redo') {
    const liveIds = new Set(project.images.items.map((item) => item.id));
    for (const cachedId of Array.from(imageBlobUrls().keys())) {
      if (!liveIds.has(cachedId)) {
        removeImageBlobUrl(cachedId);
      }
    }
  }
});

import { project } from '~/engine';

const blobUrls = new Map<string, string>();

export const getImageBlobUrl = (imageId: string): string | undefined => {
  const item = project.images.get(imageId);
  if (!item) return undefined;

  const existing = blobUrls.get(item.blobId);
  if (existing) return existing;

  const data = project.images.getBytes(imageId);
  if (!data) return undefined;

  const url = URL.createObjectURL(new Blob([data.bytes.slice()], { type: data.mimeType }));
  blobUrls.set(item.blobId, url);
  return url;
};

export const clearImageBlobUrls = (): void => {
  for (const url of blobUrls.values()) {
    URL.revokeObjectURL(url);
  }
  blobUrls.clear();
};

project.subscribe((ev) => {
  if (ev.kind === 'load') {
    clearImageBlobUrls();
    return;
  }
  if (ev.imagesChanged || ev.kind === 'undo' || ev.kind === 'redo') {
    if (blobUrls.size === 0) return;
    const liveBlobIds = new Set(project.images.items.map((item) => item.blobId));
    for (const [blobId, url] of blobUrls) {
      if (!liveBlobIds.has(blobId)) {
        URL.revokeObjectURL(url);
        blobUrls.delete(blobId);
      }
    }
  }
});

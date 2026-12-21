import type { ImageAddInput, ImageAddOptions, ImageItem } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { removeImageBlobUrl } from './blobManager';
import { getImageItem } from './service';

export function insertImage(input: ImageAddInput, options?: ImageAddOptions): { item: ImageItem; revisionId: string } {
  if (input.id) {
    removeImageBlobUrl(input.id);
  }
  return project.images.add(input, {
    ...options,
    register: options?.register ?? true,
  });
}

export interface UpdateImageOptions {
  register?: boolean;
  label?: string;
  replaceRevisionId?: string;
}

export function updateImage(
  id: string,
  patch: Partial<Pick<ImageItem, 'name' | 'base' | 'transform' | 'opacity' | 'visible'>>,
  options?: UpdateImageOptions
): string | undefined {
  const existing = getImageItem(id);
  if (!existing) return undefined;

  return project.images.update(id, patch, {
    register: options?.register ?? true,
    label: options?.label,
    replaceRevisionId: options?.replaceRevisionId,
    actionKind: 'image',
  });
}

export function removeImage(id: string, options?: { register?: boolean }) {
  removeImageBlobUrl(id);
  project.images.remove(id, { register: options?.register ?? true });
}

export function showImage(id: string) {
  const item = getImageItem(id);
  if (!item || item.visible) return;
  updateImage(id, { visible: true }, { register: true, label: `show image / ${item.name ?? item.id}` });
}

export function hideImage(id: string) {
  const item = getImageItem(id);
  if (!item || !item.visible) return;
  updateImage(id, { visible: false }, { register: true, label: `hide image / ${item.name ?? item.id}` });
}

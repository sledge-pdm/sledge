import { gzipInflate, HistoryContext, ImagePoolEntry, ImagePoolImage } from '@sledge-pdm/core';
import { projectSession } from '~/engine';
import { removeImagePoolBlobUrl } from './blobManager';
import { getEntry } from './service';

// Insert entry with a given id
export function insertEntry(entry: ImagePoolEntry, image: ImagePoolImage, options?: { register?: boolean; index?: number }) {
  removeImagePoolBlobUrl(entry.id);
  let rawBytes: Uint8Array;
  try {
    rawBytes = gzipInflate(image.deflatedBuffer);
  } catch {
    rawBytes = new Uint8Array(image.deflatedBuffer);
  }
  projectSession.insertImagePoolItem(entry, rawBytes, image.mimeType, {
    register: options?.register ?? true,
    index: options?.index,
  });
}

export function updateEntryPartial(id: string, patch: Partial<ImagePoolEntry>, options?: { register?: boolean; context?: HistoryContext }) {
  const existing = getEntry(id);
  if (!existing) return;

  projectSession.updateImagePoolItem(
    id,
    {
      name: patch.descriptionName !== undefined ? patch.descriptionName : undefined,
      base: patch.base,
      transform: patch.transform,
      opacity: patch.opacity,
      visible: patch.visible,
    },
    {
      register: options?.register === true,
      label: options?.context?.description,
      icon: options?.context?.icon,
    }
  );
}

export function removeEntry(id: string, options?: { register?: boolean }) {
  removeImagePoolBlobUrl(id);
  projectSession.removeImagePoolItem(id, { register: options?.register ?? true });
}

export function showEntry(id: string) {
  const entry = getEntry(id);
  if (!entry || entry.visible) return;
  updateEntryPartial(
    id,
    { visible: true },
    { register: true, context: { icon: '/assets/icons/actions/image.png', description: `show image / ${entry.descriptionName ?? entry.id}` } }
  );
}

export function hideEntry(id: string) {
  const entry = getEntry(id);
  if (!entry || !entry.visible) return;
  updateEntryPartial(
    id,
    { visible: false },
    { register: true, context: { icon: '/assets/icons/actions/image.png', description: `hide image / ${entry.descriptionName ?? entry.id}` } }
  );
}

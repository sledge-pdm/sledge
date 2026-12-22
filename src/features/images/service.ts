import { generateUuid, type ImageAddInput, type ImageItem, type ImageMimeType, type RawPixelData } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { bufferToBlob } from '~/utils/DataUtils';
import { pathToFileLocation } from '~/utils/FileUtils';
import { fs } from '~/utils/platform';

const DEFAULT_MIME: ImageMimeType = 'image/png';

const normalizeMimeType = (mime?: string): ImageMimeType => {
  const lower = mime?.toLowerCase();
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'image/jpeg';
  if (lower === 'image/png') return 'image/png';
  if (lower === 'image/webp') return 'image/webp';
  return DEFAULT_MIME;
};

const guessMimeFromPath = (filePath?: string): ImageMimeType => {
  const ext = filePath?.split('.').pop()?.toLowerCase();
  if (!ext) return DEFAULT_MIME;
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return DEFAULT_MIME;
};

export const cloneImageItem = (item: ImageItem): ImageItem => ({
  ...item,
  base: { ...item.base },
  transform: { ...item.transform },
});

function buildImagePayload(
  bytes: Uint8Array,
  mimeType: ImageMimeType,
  width: number,
  height: number,
  forceFit?: boolean,
  name?: string
): ImageAddInput {
  let initialScale = forceFit ? Math.min(projectStore.canvas.size.width / width, projectStore.canvas.size.height / height) : 1;
  if (width > projectStore.canvas.size.width || height > projectStore.canvas.size.height) {
    initialScale = Math.min(projectStore.canvas.size.width / width, projectStore.canvas.size.height / height);
  }

  return {
    id: generateUuid(),
    name,
    bytes,
    mimeType,
    base: { width, height },
    transform: { x: 0, y: 0, scaleX: initialScale, scaleY: initialScale, rotation: 0, flipX: false, flipY: false },
    opacity: 1,
    visible: true,
  };
}

export const getImageItem = (id: string): ImageItem | undefined => projectStore.images.items.find((e) => e.id === id);

export async function createImagePayloadFromLocalFile(imagePath: string, forceFit?: boolean): Promise<ImageAddInput> {
  const raw = await fs.readFile(imagePath);
  const mimeType = guessMimeFromPath(imagePath);
  const byteArray = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer);
  const blob = new Blob([byteArray.slice()], { type: mimeType });
  const bitmap = await createImageBitmap(blob);
  const width = bitmap.width;
  const height = bitmap.height;
  bitmap.close();
  return buildImagePayload(byteArray, mimeType, width, height, forceFit, pathToFileLocation(imagePath)?.name);
}

export async function createImagePayloadFromFile(file: File, forceFit?: boolean): Promise<ImageAddInput> {
  const mimeType = normalizeMimeType(file.type);
  const buffer = new Uint8Array(await file.arrayBuffer());
  const bitmap = await createImageBitmap(new Blob([buffer], { type: mimeType }));
  const width = bitmap.width;
  const height = bitmap.height;
  bitmap.close();
  return buildImagePayload(buffer, mimeType, width, height, forceFit, file.name);
}

export async function createImagePayloadFromRawBuffer(
  rawBuffer: RawPixelData,
  width: number,
  height: number,
  forceFit?: boolean
): Promise<ImageAddInput> {
  const blob = await bufferToBlob({ buffer: rawBuffer, width, height });
  const buffer = new Uint8Array(await blob.arrayBuffer());
  return buildImagePayload(buffer, 'image/png', width, height, forceFit);
}

export function selectImage(id?: string) {
  project.images.setSelected(id);
}

import { transferImageWebGL } from '@sledge-pdm/engine/webgl';
import { project } from '~/engine';
import { runExclusive } from '~/features/busy';
import { normalizeRotation } from '~/features/canvas';
import { refuseIfGestureOpen } from '~/features/canvas/interactionGuard';
import { activeLayer } from '~/features/layer';
import { logSystemError, logUserInfo } from '~/features/log/service';
import { loadImageData } from '~/utils/DataUtils';
import { getWebGLContext } from '~/webgl/CanvasRenderer';
import { requestCanvasRender } from '~/webgl/service';
import { removeImageBlobUrl } from './blobManager';
import { getImageItem } from './service';

export async function transferToCurrentLayer(imageId: string, removeAfter: boolean) {
  await runExclusive('imageTransfer', async () => {
    if (refuseIfGestureOpen('transferring an image', 'Images')) return;
    const active = activeLayer();
    if (!active) return;

    try {
      const transferred = await transferToLayer(active.id, imageId, removeAfter);
      if (!transferred) return;
      logUserInfo('Image transferred to active layer.');
    } catch (e) {
      logSystemError('Image transfer failed.', { label: 'Images', details: [e] });
    }
  });
}

async function transferToLayer(layerId: string, imageId: string, removeAfter: boolean): Promise<boolean> {
  const item = getImageItem(imageId);
  const layer = project.layers.get(layerId);
  const imageDataBytes = project.images.getBytes(imageId);
  const canvasSize = project.canvas.size;
  if (!canvasSize.width || !canvasSize.height || !item || !layer) return false;
  if (!imageDataBytes) {
    logSystemError(`Image bytes missing for ${imageId}`, { label: 'Images' });
    return false;
  }

  const blob = new Blob([imageDataBytes.bytes.slice()], { type: imageDataBytes.mimeType });
  const bitmap = await createImageBitmap(blob);
  const imageData = await loadImageData(bitmap);
  bitmap.close();

  const offsetX = Math.round(item.transform.x);
  const offsetY = Math.round(item.transform.y);
  const targetWidth = Math.round(item.base.width * item.transform.scaleX);
  const targetHeight = Math.round(item.base.height * item.transform.scaleY);
  const scaleX = targetWidth / item.base.width;
  const scaleY = targetHeight / item.base.height;
  const rotate = normalizeRotation(item.transform.rotation);
  const patchPixels = new Uint8Array(imageData.data.buffer, imageData.data.byteOffset, imageData.data.byteLength);

  const patch = transferImageWebGL(getWebGLContext(), {
    layerId,
    surface: layer.surface,
    canvasSize,
    tiles: project.tiles,
    transfer: {
      patchPixels,
      patchSize: { width: item.base.width, height: item.base.height },
      offset: { x: offsetX, y: offsetY },
      scale: { x: scaleX, y: scaleY },
      rotationRadians: (rotate * Math.PI) / 180,
      flipX: item.transform.flipX,
      flipY: item.transform.flipY,
    },
  });

  project.layers.applyPatch(patch, {
    removeImageIds: removeAfter ? [imageId] : undefined,
    label: 'transfer image to layer',
    actionKind: 'image',
  });
  if (removeAfter) {
    removeImageBlobUrl(imageId);
  }

  requestCanvasRender(`Image Transfer to Layer(${layerId})`);
  return true;
}

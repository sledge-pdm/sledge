import { projectSession } from '~/engine';
import { runExclusive } from '~/features/busy';
import { normalizeRotation } from '~/features/canvas';
import { activeLayer } from '~/features/layer';
import { logSystemError, logUserInfo } from '~/features/log/service';
import { loadImageData } from '~/utils/DataUtils';
import { updateFrascoCanvas } from '~/webgl/service';
import { getEntry } from './service';
import { IMAGE_POOL_TRANSFER_300ES } from './shader';

export async function transferToCurrentLayer(entryId: string, removeAfter: boolean) {
  await runExclusive('imageTransfer', async () => {
    const active = activeLayer();
    if (!active) return;

    try {
      const transferred = await transferToLayer(active.id, entryId, removeAfter);
      if (!transferred) return;
      logUserInfo('Image transferred to active layer.');
    } catch (e) {
      logSystemError('Image transfer failed.', { label: 'ImagePool', details: [e] });
    }
  });
}

async function transferToLayer(layerId: string, entryId: string, removeAfter: boolean): Promise<boolean> {
  const entry = getEntry(entryId);
  const imageDataBytes = projectSession.getImagePoolItemBytes(entryId);
  const { width: layerW, height: layerH } = projectSession.getState().canvasSize;
  if (!layerW || !layerH || !entry) return false;
  if (!imageDataBytes) {
    logSystemError(`ImagePool image missing for entry ${entryId}`, { label: 'ImagePool' });
    return false;
  }

  const blob = new Blob([imageDataBytes.bytes.slice()], { type: imageDataBytes.mimeType });
  const bitmap = await createImageBitmap(blob);
  const imageData = await loadImageData(bitmap);
  bitmap.close();

  const offsetX = Math.round(entry.transform.x);
  const offsetY = Math.round(entry.transform.y);

  const targetWidth = Math.round(entry.base.width * entry.transform.scaleX);
  const targetHeight = Math.round(entry.base.height * entry.transform.scaleY);
  const scaleX = targetWidth / entry.base.width;
  const scaleY = targetHeight / entry.base.height;
  const rotate = normalizeRotation(entry.transform.rotation);

  // Top-down RGBA8 bytes directly (no vertical flip!)
  const patchPixels = new Uint8Array(imageData.data.buffer, imageData.data.byteOffset, imageData.data.byteLength);

  const ok = projectSession.transferImagePoolPatchToLayer({
    entryId,
    layerId,
    removeAfter,
    shaderKey: 'imagePool:transfer',
    fragmentSrc: IMAGE_POOL_TRANSFER_300ES,
    uniforms: {
      u_canvas_size: [layerW, layerH],
      u_patch_size: [entry.base.width, entry.base.height],
      u_offset: [offsetX, offsetY],
      u_scale: [scaleX, scaleY],
      u_rotate: (rotate * Math.PI) / 180,
      u_flip: [entry.transform.flipX ? 1 : 0, entry.transform.flipY ? 1 : 0],
    },
    patchPixels,
    patchSize: { width: entry.base.width, height: entry.base.height },
  });

  if (ok) {
    updateFrascoCanvas(`Image Transfer to Layer(${layerId})`);
  }
  return ok;
}

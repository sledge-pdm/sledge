import { gzipInflate } from '@sledge-pdm/core';
import { projectSession } from '~/engine';
import { runExclusive } from '~/features/busy';
import { createEntryFromRawBuffer } from '~/features/image_pool';
import { activeLayer } from '~/features/layer';
import { logUserInfo, logUserWarn } from '~/features/log';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { combine_masks_subtract } from '~/utils/wasm';
import { updateFrascoCanvas } from '~/webgl/service';
import { selectionManager } from './SelectionManager';
import SelectionMask from './SelectionMask';
import { getCurrentSelectionBuffer } from './service';

export function deleteSelectedArea(props?: { layerId?: string; noAction?: boolean }): Uint8ClampedArray | undefined {
  const selection = selectionManager.getBack();
  if (!selection) return;
  const lid = props?.layerId ?? activeLayer()?.id;
  if (!lid) return;

  const bBox = selection.getBoundBox();
  if (!bBox) {
    logUserWarn('No selection to delete.');
    return;
  }

  const result = projectSession.deleteSelectedPixels(lid, selection.getMask(), {
    register: !props?.noAction,
    label: 'delete selection',
    icon: '/assets/icons/tools/rect_selection.png',
  });
  if (!result) return;

  updateFrascoCanvas('delete selected area');
  logUserInfo('Selected area cleared.');
  return result;
}

export function invertSelectionArea() {
  selectionManager.commitOffset();
  const selection = selectionManager.getBack();
  const mask = selection?.getMask();
  if (!selection || !mask || mask.length === 0) {
    logUserWarn('No selection to invert.');
    return;
  }

  const ones = new Uint8Array(mask.length).fill(1);
  const inverted = new Uint8Array(combine_masks_subtract(ones, mask));
  const next = new SelectionMask(selection.getWidth(), selection.getHeight(), inverted);
  selectionManager.commitBack(next, { label: 'invert selection', icon: '/assets/icons/actions/layer.png' });
  logUserInfo('Selection inverted.');
}

export async function convertSelectionToImage(deleteAfter?: boolean) {
  await runExclusive('selectionToImage', () => convertSelectionToImageInternal(deleteAfter));
}

async function convertSelectionToImageInternal(deleteAfter?: boolean) {
  const selectionData = getCurrentSelectionBuffer();
  if (!selectionData) return;
  const { buffer, bbox } = selectionData;
  const mask = selectionManager.getSelection()?.getMask();
  if (!mask) return;

  const { entry, image } = await createEntryFromRawBuffer(buffer, bbox.width, bbox.height);
  entry.descriptionName = '[ from selection ]';
  entry.transform.x = bbox.x;
  entry.transform.y = bbox.y;
  entry.transform.scaleX = 1;
  entry.transform.scaleY = 1;

  const rawBytes = gzipInflate(image.deflatedBuffer);
  projectSession.convertSelectionToImagePoolItem({
    entry,
    rawImageBytes: rawBytes,
    mimeType: image.mimeType,
    layerId: projectStore.layers.state.activeLayerId,
    mask01: mask,
    deleteAfter: Boolean(deleteAfter),
  });

  if (deleteAfter) {
    updateFrascoCanvas('delete selected area');
  }
}

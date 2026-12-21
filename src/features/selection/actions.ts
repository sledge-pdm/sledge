import { invertBinaryMask } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { runExclusive } from '~/features/busy';
import { createImagePayloadFromRawBuffer, insertImage } from '~/features/images';
import { activeLayer } from '~/features/layer';
import { logUserInfo, logUserWarn } from '~/features/log';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { requestCanvasRender } from '~/webgl/service';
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

  const revId = project.selection.deletePixels(lid, {
    mask: selection.getMask(),
    register: !props?.noAction,
    label: 'delete selection',
    actionKind: 'selection',
  });
  if (!revId && !project.layers.get(lid)) return;

  requestCanvasRender('delete selected area');
  logUserInfo('Selected area cleared.');
  return project.layers.readRgba(lid);
}

export function invertSelectionArea() {
  selectionManager.commitOffset();
  const selection = selectionManager.getBack();
  const mask = selection?.getMask();
  if (!selection || !mask || mask.length === 0) {
    logUserWarn('No selection to invert.');
    return;
  }

  const inverted = invertBinaryMask(mask);
  const next = new SelectionMask(selection.getWidth(), selection.getHeight(), inverted);
  selectionManager.commitBack(next, { label: 'invert selection' });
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

  const payload = await createImagePayloadFromRawBuffer(buffer, bbox.width, bbox.height);
  insertImage(
    {
      ...payload,
      name: '[ from selection ]',
      transform: {
        ...payload.transform,
        x: bbox.x,
        y: bbox.y,
        scaleX: 1,
        scaleY: 1,
      },
    },
    {
      select: true,
      clearLayerSelectionPixels: deleteAfter
        ? {
            layerId: projectStore.layers.state.activeLayerId,
            mask,
          }
        : undefined,
      clearSelection: true,
      label: 'convert selection to image',
      actionKind: 'image',
    }
  );

  if (deleteAfter) {
    requestCanvasRender('delete selected area');
  }
}

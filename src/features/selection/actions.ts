import { project } from '~/engine';
import { runExclusive } from '~/features/busy';
import { createImagePayloadFromRawBuffer, insertImage } from '~/features/images';
import { logUserInfo, logUserWarn } from '~/features/log';
import { selectionManager } from './SelectionManager';
import { getCurrentSelectionBuffer } from './service';

export function deleteSelectedArea(props?: { layerId?: string; noAction?: boolean }): void {
  if (!project.selection.hasSelection) return;
  const lid = props?.layerId ?? project.layers.activeId ?? project.layers.list[0]?.id;
  if (!lid) return;

  const revId = project.selection.deletePixels(lid, {
    register: !props?.noAction,
    label: 'delete selection',
    actionKind: 'selection',
  });
  if (!revId && !project.layers.get(lid)) return;

  logUserInfo('Selected area cleared.');
}

export function invertSelectionArea() {
  selectionManager.commitOffset();
  if (!project.selection.hasSelection) {
    logUserWarn('No selection to invert.');
    return;
  }

  project.selection.invert({ label: 'invert selection', actionKind: 'selection' });
  logUserInfo('Selection inverted.');
}

export async function convertSelectionToImage(deleteAfter?: boolean) {
  await runExclusive('selectionToImage', () => convertSelectionToImageInternal(deleteAfter));
}

async function convertSelectionToImageInternal(deleteAfter?: boolean) {
  const selectionData = getCurrentSelectionBuffer();
  if (!selectionData) return;
  const { buffer, bbox } = selectionData;
  const mask = selectionManager.getSelection();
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
            layerId: project.layers.activeId,
            mask,
          }
        : undefined,
      clearSelection: true,
      label: 'convert selection to image',
      actionKind: 'image',
    }
  );
}

import { toUint8Array } from '@sledge-pdm/core';
import { projectSession } from '~/engine';
import { runExclusive } from '~/features/busy';
import { refuseIfExclusiveEditSession } from '~/features/edit_session';
import { createEntryFromRawBuffer, insertEntry, selectEntry } from '~/features/image_pool';
import { activeIndex, addLayerTo, findLayerById, setLayerProp } from '~/features/layer';
import { getOperationTargetLayerIds } from '~/features/layer/service';
import { logSystemError, logUserError, logUserSuccess } from '~/features/log';
import { selectionManager } from '~/features/selection/SelectionManager';
import { cancelSelection, deleteSelectedArea, getCurrentSelectionBuffer } from '~/features/selection/service';
import { interactStore, setInteractStore } from '~/stores/EditorStores';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { clipboard, image } from '~/utils/platform';
import { updateFrascoCanvas } from '~/webgl/service';
import { isInputFocused, tryGetImageFromClipboard, tryGetTextFromClipboard } from './ClipboardUtils';

const LOG_LABEL = 'ClipboardActions';

export async function clipboardCopy(e?: ClipboardEvent): Promise<'layer' | 'selection' | undefined> {
  return await runExclusive('clipboardCopy', () => copyInternal(e));
}

async function copyInternal(e?: ClipboardEvent): Promise<'layer' | 'selection' | undefined> {
  const inputFocused = isInputFocused();
  if (inputFocused) return;
  if (refuseIfExclusiveEditSession('copying')) return;
  e?.preventDefault();

  try {
    if (selectionManager.hasSelection()) {
      const bufData = getCurrentSelectionBuffer();
      if (!bufData) return;
      const { buffer, bbox } = bufData;
      const clipboardImage = await image.create(toUint8Array(buffer), bbox.width, bbox.height);
      await clipboard.writeImage(clipboardImage);
      setInteractStore('placementPosition', {
        x: bbox.x,
        y: bbox.y,
      });
      logUserSuccess('selection copied!', { label: LOG_LABEL });
      return 'selection';
    } else {
      await clipboard.writeText(projectStore.layers.state.activeLayerId);
      logUserSuccess('layer copied!', { label: LOG_LABEL });
      return 'layer';
    }
  } catch (err) {
    logUserError('copy failed.', { label: LOG_LABEL, details: [err] });
  }
}

export async function clipboardCut(e?: ClipboardEvent, layerIds?: string[]) {
  await runExclusive('clipboardCut', () => cutInternal(e, layerIds));
}

async function cutInternal(e?: ClipboardEvent, layerIds?: string[]) {
  const inputFocused = isInputFocused();
  if (inputFocused) return;
  e?.preventDefault();

  const targets = getOperationTargetLayerIds(layerIds);
  if (layerIds !== undefined || targets.length > 1 || !selectionManager.hasSelection()) {
    if (refuseIfExclusiveEditSession('cutting')) return;
    if (targets.length === 0) return;
    try {
      const text = targets.length === 1 ? targets[0] : JSON.stringify({ type: 'sledge/layers', layerIds: targets });
      await clipboard.writeText(text);
      targets.forEach((id) => setLayerProp(id, 'cutFreeze', true, { register: false }));
      logUserSuccess(targets.length === 1 ? 'layer cut!' : 'layers cut!', { label: LOG_LABEL });
    } catch (err) {
      logUserError('cut failed.', { label: LOG_LABEL, details: [err] });
    }
    return;
  }

  const copyMode = await copyInternal(e);
  if (!copyMode) return;

  deleteSelectedArea({
    layerId: projectStore.layers.state.activeLayerId,
    noAction: false,
  });
}

function getClipboardLayerIds(text: string): string[] | undefined {
  try {
    const data = JSON.parse(text);
    if (data?.type !== 'sledge/layers' || !Array.isArray(data.layerIds) || data.layerIds.length < 2) return;
    if (!data.layerIds.every((id: unknown) => typeof id === 'string')) return;
    return Array.from(new Set<string>(data.layerIds));
  } catch {
    return;
  }
}

function pasteLayers(layerIds: string[]) {
  const sources = layerIds.map((id) => ({ meta: findLayerById(id), v3: projectSession.getLayer(id) }));
  if (sources.some((s) => !s.meta || !s.v3)) return;
  const layers = sources.map((s) => ({ meta: s.meta!, v3: s.v3! }));

  if (layers.every((l) => l.meta.cutFreeze)) {
    const beforeOrder = projectStore.layers.layers.map((layer) => layer.id);
    const targetIndex = activeIndex();
    const remaining = beforeOrder.filter((id) => !layerIds.includes(id));
    const insertIndex = beforeOrder.slice(0, Math.max(0, targetIndex)).filter((id) => !layerIds.includes(id)).length;
    const afterOrder = [...remaining.slice(0, insertIndex), ...layerIds, ...remaining.slice(insertIndex)];
    layers.forEach((l) => setLayerProp(l.meta.id, 'cutFreeze', false, { register: false }));
    projectSession.reorderLayers(afterOrder, {
      register: true,
      label: `paste ${layers.length} cut layers`,
      icon: '/assets/icons/context_menu/cut.png',
    });
    updateFrascoCanvas('paste cut layers');
  } else {
    const insertIndex = activeIndex();
    layers.forEach((l, index) => {
      addLayerTo(insertIndex + index, { ...l.meta, cutFreeze: false }, { initSurface: l.v3.surface, register: false, uniqueName: false });
    });
  }
}

export async function clipboardPaste(e?: ClipboardEvent) {
  await runExclusive('clipboardPaste', () => pasteInternal(e));
}

async function pasteInternal(e?: ClipboardEvent) {
  const inputFocused = isInputFocused();
  if (inputFocused) return;
  if (refuseIfExclusiveEditSession('pasting')) return;
  e?.preventDefault();

  try {
    if (selectionManager.hasSelection()) cancelSelection();

    // 1. check layer id paste
    const textData = await tryGetTextFromClipboard();
    if (textData) {
      const layerIds = getClipboardLayerIds(textData);
      if (layerIds) {
        pasteLayers(layerIds);
        return;
      }
      const srcLayer = findLayerById(textData);
      if (srcLayer) {
        const srcV3 = projectSession.getLayer(textData);
        if (!srcV3) {
          logUserError('layer buffer not found.', { label: LOG_LABEL });
          return;
        }
        const isCut = srcLayer.cutFreeze;
        if (isCut) {
          const insertIndex = activeIndex();
          projectSession.moveCutLayer(srcLayer.id, insertIndex, { register: true });
          updateFrascoCanvas('paste cut layer');
        } else {
          addLayerTo(activeIndex(), srcLayer, { initSurface: srcV3.surface, register: false, uniqueName: false });
        }
      }
    } else {
      // 2. check image paste
      const data = await tryGetImageFromClipboard();
      if (data) {
        const { buffer, width, height } = data;
        const { entry, image: poolImg } = await createEntryFromRawBuffer(buffer, width, height);
        entry.descriptionName = '[ from clipboard ]';
        const placementPos = interactStore.placementPosition ?? { x: 0, y: 0 };
        entry.transform.x = placementPos.x;
        entry.transform.y = placementPos.y;
        insertEntry(entry, poolImg);
        selectEntry(entry.id);
        logUserSuccess('pasted!', { label: LOG_LABEL });
      } else {
        logSystemError('Failed to read clipboard contents.', { label: LOG_LABEL });
        logUserError('paste failed.', { label: LOG_LABEL });
      }
    }
  } catch (err) {
    logSystemError('Failed to read clipboard contents.', { label: LOG_LABEL, details: [err] });
    logUserError('paste failed.', { label: LOG_LABEL, details: [err] });
  }
}

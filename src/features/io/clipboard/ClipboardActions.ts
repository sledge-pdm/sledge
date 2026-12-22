import { toUint8Array } from '@sledge-pdm/engine';
import { createSignal } from 'solid-js';
import { project } from '~/engine';
import { runExclusive } from '~/features/busy';
import { refuseIfGestureOpen } from '~/features/canvas/interactionGuard';
import { createImagePayloadFromRawBuffer, insertImage } from '~/features/images';
import { activeIndex, addLayerTo } from '~/features/layer';
import { getOperationTargetLayerIds } from '~/features/layer/service';
import { logSystemError, logUserError, logUserSuccess } from '~/features/log';
import { selectionManager } from '~/features/selection/SelectionManager';
import { cancelSelection, deleteSelectedArea, getCurrentSelectionBuffer } from '~/features/selection/service';
import { interactStore, setInteractStore } from '~/stores/EditorStores';
import { clipboard, image } from '~/utils/platform';
import { isInputFocused, tryGetImageFromClipboard, tryGetTextFromClipboard } from './ClipboardUtils';

const LOG_LABEL = 'ClipboardActions';

const [cutLayerIdSet, setCutLayerIdSet] = createSignal<ReadonlySet<string>>(new Set<string>());

export function isLayerCut(layerId: string): boolean {
  return cutLayerIdSet().has(layerId);
}

export function setCutLayerIds(layerIds: Iterable<string>): void {
  setCutLayerIdSet(new Set(layerIds));
}

export function clearCutLayers(): void {
  if (cutLayerIdSet().size > 0) {
    setCutLayerIdSet(new Set<string>());
  }
}

project.subscribe((ev) => {
  if (ev.kind === 'load') {
    clearCutLayers();
  }
});

export async function clipboardCopy(e?: ClipboardEvent): Promise<'layer' | 'selection' | undefined> {
  if (isInputFocused()) return;
  return await runExclusive('clipboardCopy', () => copyInternal(e));
}

async function copyInternal(e?: ClipboardEvent): Promise<'layer' | 'selection' | undefined> {
  if (refuseIfGestureOpen('copying', LOG_LABEL)) return;
  e?.preventDefault();

  try {
    if (selectionManager.hasSelection()) {
      const bufData = getCurrentSelectionBuffer();
      if (!bufData) return;
      const { buffer, bbox } = bufData;
      const clipboardImage = await image.create(toUint8Array(buffer), bbox.width, bbox.height);
      await clipboard.writeImage(clipboardImage);
      clearCutLayers();
      setInteractStore('placementPosition', {
        x: bbox.x,
        y: bbox.y,
      });
      logUserSuccess('selection copied!', { label: LOG_LABEL });
      return 'selection';
    } else {
      await clipboard.writeText(project.layers.activeId);
      clearCutLayers();
      logUserSuccess('layer copied!', { label: LOG_LABEL });
      return 'layer';
    }
  } catch (err) {
    logUserError('copy failed.', { label: LOG_LABEL, details: [err] });
  }
}

export async function clipboardCut(e?: ClipboardEvent, layerIds?: string[]) {
  if (isInputFocused()) return;
  await runExclusive('clipboardCut', () => cutInternal(e, layerIds));
}

async function cutInternal(e?: ClipboardEvent, layerIds?: string[]) {
  e?.preventDefault();

  const targets = getOperationTargetLayerIds(layerIds);
  if (layerIds !== undefined || targets.length > 1 || !selectionManager.hasSelection()) {
    if (refuseIfGestureOpen('cutting', LOG_LABEL)) return;
    if (targets.length === 0) return;
    try {
      const text = targets.length === 1 ? targets[0] : JSON.stringify({ type: 'sledge/layers', layerIds: targets });
      await clipboard.writeText(text);
      setCutLayerIds(targets);
      logUserSuccess(targets.length === 1 ? 'layer cut!' : 'layers cut!', { label: LOG_LABEL });
    } catch (err) {
      logUserError('cut failed.', { label: LOG_LABEL, details: [err] });
    }
    return;
  }

  const copyMode = await copyInternal(e);
  if (!copyMode) return;

  deleteSelectedArea({
    layerId: project.layers.activeId,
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
  const sources = layerIds.map((id) => project.layers.get(id));
  if (sources.some((s) => !s)) return;
  const layers = sources.map((s) => s!);

  if (layers.every((l) => isLayerCut(l.id))) {
    const beforeOrder = project.layers.list.map((layer) => layer.id);
    const targetIndex = activeIndex();
    const remaining = beforeOrder.filter((id) => !layerIds.includes(id));
    const insertIndex = beforeOrder.slice(0, Math.max(0, targetIndex)).filter((id) => !layerIds.includes(id)).length;
    const afterOrder = [...remaining.slice(0, insertIndex), ...layerIds, ...remaining.slice(insertIndex)];
    clearCutLayers();
    project.layers.reorder(afterOrder, {
      register: true,
      label: `paste ${layers.length} cut layers`,
      actionKind: 'layer',
    });
  } else {
    const insertIndex = activeIndex();
    layers.forEach((l, index) => {
      addLayerTo(
        insertIndex + index,
        {
          name: l.name,
          visible: l.visible,
          opacity: l.opacity,
          blendMode: l.blendMode,
        },
        { initSurface: l.surface, register: true, uniqueName: false }
      );
    });
  }
}

export async function clipboardPaste(e?: ClipboardEvent) {
  if (isInputFocused()) return;
  await runExclusive('clipboardPaste', () => pasteInternal(e));
}

async function pasteInternal(e?: ClipboardEvent) {
  if (refuseIfGestureOpen('pasting', LOG_LABEL)) return;
  e?.preventDefault();

  try {
    if (selectionManager.hasSelection()) cancelSelection();

    const textData = await tryGetTextFromClipboard();
    if (textData) {
      const layerIds = getClipboardLayerIds(textData);
      if (layerIds) {
        pasteLayers(layerIds);
        return;
      }
      const engineLayer = project.layers.get(textData);
      if (engineLayer) {
        const isCut = isLayerCut(engineLayer.id);
        if (isCut) {
          const insertIndex = activeIndex();
          clearCutLayers();
          project.layers.moveToIndex(engineLayer.id, insertIndex, {
            register: true,
            label: `paste cut layer / ${engineLayer.name}`,
            actionKind: 'layer',
          });
        } else {
          addLayerTo(
            activeIndex(),
            {
              name: engineLayer.name,
              visible: engineLayer.visible,
              opacity: engineLayer.opacity,
              blendMode: engineLayer.blendMode,
            },
            { initSurface: engineLayer.surface, register: true, uniqueName: false }
          );
        }
      }
    } else {
      const data = await tryGetImageFromClipboard();
      if (data) {
        const { buffer, width, height } = data;
        const payload = await createImagePayloadFromRawBuffer(buffer, width, height);
        const placementPos = interactStore.placementPosition ?? { x: 0, y: 0 };
        insertImage({
          ...payload,
          name: '[ from clipboard ]',
          transform: {
            ...payload.transform,
            x: placementPos.x,
            y: placementPos.y,
          },
        });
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

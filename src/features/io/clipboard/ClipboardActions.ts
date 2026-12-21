import { toUint8Array } from '@sledge-pdm/engine';
import { createSignal } from 'solid-js';
import { hasActiveStroke, project } from '~/engine';
import { runExclusive } from '~/features/busy';
import { createImagePayloadFromRawBuffer, insertImage, selectImage } from '~/features/images';
import { activeIndex, addLayerTo, findLayerById } from '~/features/layer';
import { getOperationTargetLayerIds } from '~/features/layer/service';
import { logSystemError, logUserError, logUserSuccess } from '~/features/log';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { selectionManager } from '~/features/selection/SelectionManager';
import { cancelSelection, deleteSelectedArea, getCurrentSelectionBuffer } from '~/features/selection/service';
import { interactStore, setInteractStore } from '~/stores/EditorStores';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { clipboard, image } from '~/utils/platform';
import { requestCanvasRender } from '~/webgl/service';
import { isInputFocused, tryGetImageFromClipboard, tryGetTextFromClipboard } from './ClipboardUtils';

const LOG_LABEL = 'ClipboardActions';

const [cutLayerIdSet, setCutLayerIdSet] = createSignal<ReadonlySet<string>>(new Set<string>());

export function getCutLayerIds(): ReadonlySet<string> {
  return cutLayerIdSet();
}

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

function refuseIfGestureOpen(action: string): boolean {
  const open: string[] = [];
  if (hasActiveStroke()) open.push('stroke');
  if (floatingMoveManager.isMoving()) open.push('move');
  if (open.length === 0) return false;
  logUserError(`commit or cancel ${open.join(', ')} before ${action}.`, { label: LOG_LABEL });
  return true;
}

export async function clipboardCopy(e?: ClipboardEvent): Promise<'layer' | 'selection' | undefined> {
  return await runExclusive('clipboardCopy', () => copyInternal(e));
}

async function copyInternal(e?: ClipboardEvent): Promise<'layer' | 'selection' | undefined> {
  const inputFocused = isInputFocused();
  if (inputFocused) return;
  if (refuseIfGestureOpen('copying')) return;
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
      await clipboard.writeText(projectStore.layers.state.activeLayerId);
      clearCutLayers();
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
    if (refuseIfGestureOpen('cutting')) return;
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
  const sources = layerIds.map((id) => project.layers.get(id));
  if (sources.some((s) => !s)) return;
  const layers = sources.map((s) => s!);

  if (layers.every((l) => isLayerCut(l.id))) {
    const beforeOrder = projectStore.layers.layers.map((layer) => layer.id);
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
    requestCanvasRender('paste cut layers');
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
        { initSurface: l.surface, register: false, uniqueName: false }
      );
    });
  }
}

export async function clipboardPaste(e?: ClipboardEvent) {
  await runExclusive('clipboardPaste', () => pasteInternal(e));
}

async function pasteInternal(e?: ClipboardEvent) {
  const inputFocused = isInputFocused();
  if (inputFocused) return;
  if (refuseIfGestureOpen('pasting')) return;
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
      const srcLayer = findLayerById(textData);
      if (srcLayer) {
        const engineLayer = project.layers.get(textData);
        if (!engineLayer) {
          logUserError('layer buffer not found.', { label: LOG_LABEL });
          return;
        }
        const isCut = isLayerCut(srcLayer.id);
        if (isCut) {
          const insertIndex = activeIndex();
          clearCutLayers();
          project.layers.moveToIndex(srcLayer.id, insertIndex, {
            register: true,
            label: `paste cut layer / ${srcLayer.name}`,
            actionKind: 'layer',
          });
          requestCanvasRender('paste cut layer');
        } else {
          addLayerTo(
            activeIndex(),
            {
              name: srcLayer.name,
              visible: srcLayer.visible,
              opacity: srcLayer.opacity,
              blendMode: srcLayer.blendMode,
            },
            { initSurface: engineLayer.surface, register: false, uniqueName: false }
          );
        }
      }
    } else {
      const data = await tryGetImageFromClipboard();
      if (data) {
        const { buffer, width, height } = data;
        const payload = await createImagePayloadFromRawBuffer(buffer, width, height);
        const placementPos = interactStore.placementPosition ?? { x: 0, y: 0 };
        const { item } = insertImage({
          ...payload,
          name: '[ from clipboard ]',
          transform: {
            ...payload.transform,
            x: placementPos.x,
            y: placementPos.y,
          },
        });
        selectImage(item.id);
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

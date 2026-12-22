import { BlendMode, type Layer, type RGBA } from '@sledge-pdm/engine';
import { activeLayerId, layerSelectionEnabled, layersRev, project, selectedLayerIds } from '~/engine';
import { fitCanvasInVisibleArea } from '~/features/canvas';
import { refuseIfGestureOpen } from '~/features/canvas/interactionGuard';
import { computeEffectPatches } from '~/features/effect/Effects';
import { logUserError, logUserInfo, logUserWarn } from '~/features/log/service';
import { perfCollector } from '~/features/perf';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { cancelMove, cancelSelection } from '~/features/selection/service';
import { globalConfig } from '~/stores/GlobalStores';
import { dialog } from '~/utils/platform';
import { getWebGLContext } from '~/webgl/CanvasRenderer';
import { addLayer, removeLayer, RemoveLayerOptions } from './actions';

const LOG_LABEL = 'LayerService';

export const NEW_LAYER_PROPS: Pick<Layer, 'name' | 'kind' | 'visible' | 'opacity' | 'blendMode'> = {
  name: 'layer 1',
  kind: 'raster',
  visible: true,
  opacity: 1,
  blendMode: BlendMode.normal,
};

export function duplicateLayer(layerId: string) {
  const layer = project.layers.get(layerId);
  if (!layer) return;
  perfCollector.measureOpSync(
    { kind: 'layer.duplicate', category: 'layer', mode: 'oneshot', params: { layerCount: project.layers.list.length } },
    (op) => {
      const t0 = op ? performance.now() : 0;
      const added = addLayer(
        {
          name: layer.name,
          visible: layer.visible,
          opacity: layer.opacity,
          blendMode: layer.blendMode,
        },
        { initSurface: layer.surface }
      );
      if (op) op.addPhase('execute', performance.now() - t0);
      if (!added) return;
      logUserInfo(`Layer "${layer.name}" duplicated.`, { label: LOG_LABEL });
    }
  );
}

export function duplicateLayers(layerIds?: string[]) {
  if (refuseIfGestureOpen('duplicating a layer', LOG_LABEL)) return;
  const targets = getOperationTargetLayerIds(layerIds);
  targets.forEach((id) => duplicateLayer(id));
  if (targets.length > 0) resetSelectionState();
}

export async function mergeToBelowLayer(layerId: string) {
  if (refuseIfGestureOpen('merging a layer', LOG_LABEL)) return;
  const originLayerIndex = getLayerIndex(layerId);
  const targetLayerIndex = originLayerIndex + 1;
  const list = project.layers.list;
  if (originLayerIndex < 0 || targetLayerIndex >= list.length) return;

  const originLayer = list[originLayerIndex];
  const targetLayer = list[targetLayerIndex];
  perfCollector.measureOpSync({ kind: 'layer.mergeDown', category: 'layer', mode: 'oneshot', params: { layerCount: list.length } }, (op) => {
    const t0 = op ? performance.now() : 0;
    const merged = project.layers.mergeDown(originLayer.id, targetLayer.id);
    if (op) op.addPhase('execute', performance.now() - t0);
    if (merged) {
      logUserInfo(`Layer "${originLayer.name}" merged into "${targetLayer.name}".`, { label: LOG_LABEL });
    }
  });
}

export function setActiveLayerId(id: string): void {
  const layer = project.layers.get(id);
  if (layer) {
    if (!layer.visible) {
      logUserError('Cannot set inactive layer to active', { label: LOG_LABEL });
      return;
    }
    if (project.layers.activeId === id) return;

    if (floatingMoveManager.isMoving()) {
      cancelMove();
      cancelSelection();
    }

    project.layers.setActive(id);
  }
}

export function getActiveLayerIndex(): number {
  return getLayerIndex(activeLayerId());
}

export function getLayerIndex(layerId: string) {
  return allLayers().findIndex((l) => l.id === layerId);
}

type LayerOrder = 'asc' | 'desc';

function normalizeLayerIds(layerIds: string[], order: LayerOrder = 'asc') {
  const uniqueIds = Array.from(new Set(layerIds));
  const withIndex = uniqueIds.map((id) => ({ id, index: getLayerIndex(id) })).filter((item) => item.index !== -1);
  withIndex.sort((a, b) => (order === 'asc' ? a.index - b.index : b.index - a.index));
  return withIndex.map((item) => item.id);
}

export function getOperationTargetLayerIds(layerIds?: string[], options?: { fallbackToActive?: boolean; order?: LayerOrder }) {
  const fallbackToActive = options?.fallbackToActive ?? true;
  const order = options?.order ?? 'asc';

  let targets: string[] = [];
  if (!layerIds || layerIds.length === 0) {
    const selected = selectedLayerIds();
    if (layerSelectionEnabled() && selected.size > 0) {
      targets = Array.from(selected);
    }

    const active = activeLayerId();
    if (targets.length === 0 && fallbackToActive && active) {
      targets = [active];
    }
  } else {
    targets = layerIds;
  }

  return normalizeLayerIds(targets, order);
}

export function summarizeLayerNames(layerIds: string[]) {
  const names = layerIds.map((id) => findLayerById(id)?.name ?? id);
  if (names.length === 0) return '';
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 3).join(', ')}... (+${names.length - 3})`;
}

function dropFromSelection(layerIds: string[]) {
  if (!layerIds.length) return;
  const updated = new Set(project.layers.selectedIds);
  layerIds.forEach((id) => updated.delete(id));
  project.layers.setSelected(project.layers.selectionEnabled, updated);
}

export function resetSelectionState() {
  project.layers.setSelected(false, new Set<string>());
}

export const resetAllLayers = () => {
  if (refuseIfGestureOpen('resetting the layers', LOG_LABEL)) return;
  project.layers.clearAll({ register: false });
  fitCanvasInVisibleArea();
};

export const removeLayerFromUser = async (layerId: string, options?: RemoveLayerOptions) => {
  await removeLayersFromUser([layerId], options);
};

export const removeLayersFromUser = async (layerIds?: string[], options?: RemoveLayerOptions) => {
  if (refuseIfGestureOpen('removing a layer', LOG_LABEL)) return;
  const targets = getOperationTargetLayerIds(layerIds, { order: 'desc' });
  if (targets.length === 0) {
    logUserWarn('No layer selected for removal.', { label: LOG_LABEL });
    return;
  }

  if (project.layers.list.length - targets.length < 1) {
    logUserWarn('Cannot remove all layers. At least one layer must remain.', { label: LOG_LABEL });
    return;
  }

  if (globalConfig.editor.requireConfirmBeforeLayerRemove) {
    const message =
      targets.length === 1
        ? `Sure to remove layer "${summarizeLayerNames(targets)}"?`
        : `Sure to remove ${targets.length} layers? (${summarizeLayerNames(targets)})`;
    const removeConfirmed = await dialog.confirm(message, {
      title: 'Remove Layer',
    });
    if (!removeConfirmed) return;
  }

  targets.forEach((id) => removeLayer(id, options));
  dropFromSelection(targets);
  resetSelectionState();
};

export const clearLayersFromUser = async (layerIds?: string[]) => {
  if (refuseIfGestureOpen('clearing a layer', LOG_LABEL)) return;
  const targets = getOperationTargetLayerIds(layerIds);
  if (targets.length === 0) {
    logUserWarn('No layer selected for clear.', { label: LOG_LABEL });
    return;
  }

  if (globalConfig.editor.requireConfirmBeforeLayerClear) {
    const confirmed = await dialog.confirm(
      targets.length === 1
        ? `Sure to clear layer "${summarizeLayerNames(targets)}"?`
        : `Sure to clear ${targets.length} layers? (${summarizeLayerNames(targets)})`,
      {
        title: 'Clear Layer',
      }
    );
    if (!confirmed) return;
  }

  targets.forEach((id) => clearLayer(id));
  resetSelectionState();
};

export const clearLayerFromUser = async (layerId: string) => {
  await clearLayersFromUser([layerId]);
};

export function clearLayer(layerId: string) {
  if (refuseIfGestureOpen('clearing a layer', LOG_LABEL)) return;
  const name = findLayerById(layerId)?.name ?? layerId;
  perfCollector.measureOpSync(
    { kind: 'layer.clear', category: 'layer', mode: 'oneshot', params: { layerCount: project.layers.list.length } },
    (op) => {
      const t0 = op ? performance.now() : 0;
      const cleared = project.layers.clear(layerId);
      if (op) op.addPhase('execute', performance.now() - t0);
      if (cleared) {
        logUserInfo(`Layer "${name}" cleared.`, { label: LOG_LABEL });
      }
    }
  );
}

export const allLayers = () => {
  layersRev();
  return project.layers.list;
};
export const findLayerById = (id: string) => {
  layersRev();
  return project.layers.get(id);
};
export const activeLayer = () => findLayerById(activeLayerId()) || allLayers()[0];
export const activeIndex = () => allLayers().findIndex((layer) => layer.id === activeLayerId());

export function setCanvasBackground(color: RGBA) {
  project.canvas.setBackground(color);
}

export function selectLayer(layerId: string) {
  if (!project.layers.get(layerId)) return;
  const updated = new Set(project.layers.selectedIds);
  updated.add(layerId);
  project.layers.setSelected(project.layers.selectionEnabled, updated);
}

export function deselectLayer(layerId: string) {
  const updated = new Set(project.layers.selectedIds);
  updated.delete(layerId);
  project.layers.setSelected(project.layers.selectionEnabled, updated);
}

export function getSelectedLayers(noFallbackToActive: boolean = false): string[] {
  return getOperationTargetLayerIds(undefined, { fallbackToActive: !noFallbackToActive });
}

export const flipLayers = (
  layerIds?: string[],
  options?: {
    flipX?: boolean;
    flipY?: boolean;
  }
) => {
  if (refuseIfGestureOpen('flipping a layer', LOG_LABEL)) return;
  if (!options?.flipX && !options?.flipY) return;
  const targets = getOperationTargetLayerIds(layerIds);
  if (targets.length === 0) {
    logUserWarn('No layer selected for flip.', { label: LOG_LABEL });
    return;
  }

  const gl = getWebGLContext();
  perfCollector.measureOpSync(
    {
      kind: 'layer.flip',
      category: 'layer',
      mode: 'oneshot',
      params: {
        layerCount: targets.length,
        flipX: Boolean(options.flipX),
        flipY: Boolean(options.flipY),
        backend: gl ? 'webgl' : 'cpu',
      },
    },
    (op) => {
      const tCompute0 = op ? performance.now() : 0;
      const targetLayers = targets.map((id) => project.layers.get(id)).filter((l): l is Layer => l !== undefined);
      const layerPatches = computeEffectPatches(gl, targetLayers, { kind: 'flip', flipX: options.flipX, flipY: options.flipY });
      if (gl && op) op.addPhase('compute', performance.now() - tCompute0);

      const tApply0 = op ? performance.now() : 0;
      project.layers.flip(targets, { flipX: options.flipX, flipY: options.flipY, layerPatches });
      if (op) op.addPhase('apply', performance.now() - tApply0);
    }
  );
};

export const flipAllLayer = (options?: { flipX?: boolean; flipY?: boolean }) => {
  if (refuseIfGestureOpen('flipping the canvas', LOG_LABEL)) return;
  if (!options?.flipX && !options?.flipY) return;
  const ids = project.layers.list.map((l) => l.id);
  flipLayers(ids, options);
};

export const rotateAllLayer = (direction: 'cw' | 'ccw') => {
  if (refuseIfGestureOpen('rotating the canvas', LOG_LABEL)) return;
  const gl = getWebGLContext();
  perfCollector.measureOpSync(
    {
      kind: 'canvas.rotate',
      category: 'canvas',
      mode: 'oneshot',
      params: {
        direction,
        layerCount: project.layers.list.length,
        backend: gl ? 'webgl' : 'cpu',
      },
    },
    (op) => {
      const tCompute0 = op ? performance.now() : 0;
      const layerPatches = computeEffectPatches(gl, project.layers.list, { kind: 'rotate90', direction });
      if (gl && op) op.addPhase('compute', performance.now() - tCompute0);

      const tApply0 = op ? performance.now() : 0;
      const rotated = project.canvas.rotate90(direction, { layerPatches });
      if (op) op.addPhase('apply', performance.now() - tApply0);
      if (rotated) {
        fitCanvasInVisibleArea();
      }
    }
  );
};

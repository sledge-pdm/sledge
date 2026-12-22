import { BlendMode, type Layer, type LayerPatch, type RGBA } from '@sledge-pdm/engine';
import { applyEffectWebGL } from '@sledge-pdm/engine/webgl';
import { project } from '~/engine';
import { fitCanvasInVisibleArea } from '~/features/canvas';
import { refuseIfGestureOpen } from '~/features/canvas/interactionGuard';
import { logUserError, logUserInfo, logUserWarn } from '~/features/log/service';
import { perfCollector } from '~/features/perf';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { cancelMove, cancelSelection } from '~/features/selection/service';
import { globalConfig } from '~/stores/GlobalStores';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { dialog } from '~/utils/platform';
import { getWebGLContext } from '~/webgl/CanvasRenderer';
import { requestCanvasRender } from '~/webgl/service';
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
      requestCanvasRender(`Layer(${layerId}) duplicated`);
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
  if (originLayerIndex < 0 || targetLayerIndex >= projectStore.layers.layers.length) return;

  const originLayer = projectStore.layers.layers[originLayerIndex];
  const targetLayer = projectStore.layers.layers[targetLayerIndex];
  perfCollector.measureOpSync(
    { kind: 'layer.mergeDown', category: 'layer', mode: 'oneshot', params: { layerCount: project.layers.list.length } },
    (op) => {
      const t0 = op ? performance.now() : 0;
      const merged = project.layers.mergeDown(originLayer.id, targetLayer.id);
      if (op) op.addPhase('execute', performance.now() - t0);
      if (merged) {
        requestCanvasRender(`Layer(${originLayer.id}) merged into (${targetLayer.id})`);
        logUserInfo(`Layer "${originLayer.name}" merged into "${targetLayer.name}".`, { label: LOG_LABEL });
      }
    }
  );
}

export function setActiveLayerId(id: string): void {
  const layer = findLayerById(id);
  if (layer) {
    if (!layer.visible) {
      logUserError('Cannot set inactive layer to active', { label: LOG_LABEL });
      return;
    }
    if (projectStore.layers.state.activeLayerId === id) return;

    if (floatingMoveManager.isMoving()) {
      cancelMove();
      cancelSelection();
    }

    project.layers.setActive(id);
  }
}

export function getActiveLayerIndex(): number {
  return getLayerIndex(projectStore.layers.state.activeLayerId);
}

export function getLayerIndex(layerId: string) {
  return projectStore.layers.layers.findIndex((l) => l.id === layerId);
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
    if (projectStore.layers.state.selectionEnabled && projectStore.layers.state.selected.size > 0) {
      targets = Array.from(projectStore.layers.state.selected);
    }

    if (targets.length === 0 && fallbackToActive && projectStore.layers.state.activeLayerId) {
      targets = [projectStore.layers.state.activeLayerId];
    }
  } else {
    targets = layerIds;
  }

  return normalizeLayerIds(targets, order);
}

export function summarizeLayerNames(layerIds: string[]) {
  const names = layerIds.map((id) => projectStore.layers.layers.find((l) => l.id === id)?.name ?? id);
  if (names.length === 0) return '';
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 3).join(', ')}... (+${names.length - 3})`;
}

function dropFromSelection(layerIds: string[]) {
  if (!layerIds.length) return;
  const updated = new Set(projectStore.layers.state.selected);
  layerIds.forEach((id) => updated.delete(id));
  project.layers.setSelected(projectStore.layers.state.selectionEnabled, updated);
}

export function resetSelectionState() {
  project.layers.setSelected(false, new Set<string>());
}

export const resetAllLayers = () => {
  if (refuseIfGestureOpen('resetting the layers', LOG_LABEL)) return;
  project.layers.clearAll({ register: false });
  requestCanvasRender('Reset all layers');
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

  if (projectStore.layers.layers.length - targets.length < 1) {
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
        requestCanvasRender(`Layer(${layerId}) cleared`);
        logUserInfo(`Layer "${name}" cleared.`, { label: LOG_LABEL });
      }
    }
  );
}

export const allLayers = () => projectStore.layers.layers;
export const findLayerById = (id: string) => allLayers().find((layer) => layer.id === id);
export const activeLayer = () => findLayerById(projectStore.layers.state.activeLayerId) || allLayers()[0];
export const activeIndex = () => allLayers().findIndex((layer) => layer.id === projectStore.layers.state.activeLayerId);

export function setCanvasBackground(color: RGBA) {
  if (project.canvas.setBackground(color)) {
    requestCanvasRender('canvas background changed');
  }
}

export function selectLayer(layerId: string) {
  if (!findLayerById(layerId)) return;
  const updated = new Set(projectStore.layers.state.selected);
  updated.add(layerId);
  project.layers.setSelected(projectStore.layers.state.selectionEnabled, updated);
}

export function deselectLayer(layerId: string) {
  const updated = new Set(projectStore.layers.state.selected);
  updated.delete(layerId);
  project.layers.setSelected(projectStore.layers.state.selectionEnabled, updated);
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
      const layerPatches: LayerPatch[] = [];
      if (gl) {
        const tCompute0 = op ? performance.now() : 0;
        const canvasSize = project.canvas.size;
        for (const id of targets) {
          const layer = project.layers.get(id);
          if (!layer || layer.surface.tiles.size === 0) continue;
          layerPatches.push(
            applyEffectWebGL(gl, {
              layerId: id,
              surface: layer.surface,
              canvasSize,
              tiles: project.tiles,
              spec: { kind: 'flip', flipX: options.flipX, flipY: options.flipY },
            })
          );
        }
        if (op) op.addPhase('compute', performance.now() - tCompute0);
      }

      const tApply0 = op ? performance.now() : 0;
      const flipped = project.layers.flip(targets, { flipX: options.flipX, flipY: options.flipY, layerPatches });
      if (op) op.addPhase('apply', performance.now() - tApply0);
      if (flipped) {
        requestCanvasRender('flip layers');
      }
    }
  );
};

export const flipAllLayer = (options?: { flipX?: boolean; flipY?: boolean }) => {
  if (refuseIfGestureOpen('flipping the canvas', LOG_LABEL)) return;
  if (!options?.flipX && !options?.flipY) return;
  const ids = allLayers().map((l) => l.id);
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
      const layerPatches: LayerPatch[] = [];
      if (gl) {
        const tCompute0 = op ? performance.now() : 0;
        const canvasSize = project.canvas.size;
        for (const layer of project.layers.list) {
          if (layer.surface.tiles.size === 0) continue;
          layerPatches.push(
            applyEffectWebGL(gl, {
              layerId: layer.id,
              surface: layer.surface,
              canvasSize,
              tiles: project.tiles,
              spec: { kind: 'rotate90', direction },
            })
          );
        }
        if (op) op.addPhase('compute', performance.now() - tCompute0);
      }

      const tApply0 = op ? performance.now() : 0;
      const rotated = project.canvas.rotate90(direction, { layerPatches });
      if (op) op.addPhase('apply', performance.now() - tApply0);
      if (rotated) {
        fitCanvasInVisibleArea();
        requestCanvasRender('rotate canvas');
      }
    }
  );
};

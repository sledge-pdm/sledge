// Layer domain service - Stateful layer operations backed by ProjectSession

import { BaseLayerColorMode, BlendMode, Layer, LayerType } from '@sledge-pdm/core';
import { projectSession } from '~/engine';
import { fitCanvasInVisibleArea } from '~/features/canvas';
import { refuseIfExclusiveEditSession } from '~/features/edit_session';
import { logUserError, logUserInfo, logUserWarn } from '~/features/log/service';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { cancelMove, cancelSelection } from '~/features/selection/service';
import { globalConfig } from '~/stores/GlobalStores';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { dialog } from '~/utils/platform';
import { updateFrascoCanvas } from '~/webgl/service';
import { addLayer, removeLayer, RemoveLayerOptions } from './actions';
import { changeBaseLayerColor } from './model';

const LOG_LABEL = 'LayerService';

export const NEW_LAYER_PROPS: Omit<Layer, 'id'> = {
  name: 'layer 1',
  type: LayerType.Dot,
  enabled: true,
  opacity: 1,
  mode: BlendMode.normal,
  cutFreeze: false,
};

export function duplicateLayer(layerId: string) {
  const layer = findLayerById(layerId);
  const v3Layer = projectSession.getLayer(layerId);
  if (!layer || !v3Layer) return;
  // Zero-copy structural sharing: duplicated layer shares immutable tile IDs with source!
  const added = addLayer(
    {
      name: layer.name,
      type: layer.type,
      enabled: layer.enabled,
      opacity: layer.opacity,
      mode: layer.mode,
    },
    { initSurface: v3Layer.surface }
  );
  if (!added) return;
  updateFrascoCanvas(`Layer(${layerId}) duplicated`);
  logUserInfo(`Layer "${layer.name}" duplicated.`, { label: LOG_LABEL });
}

export function duplicateLayers(layerIds?: string[]) {
  if (refuseIfExclusiveEditSession('duplicating a layer')) return;
  const targets = getOperationTargetLayerIds(layerIds);
  targets.forEach((id) => duplicateLayer(id));
  if (targets.length > 0) resetSelectionState();
}

export async function mergeToBelowLayer(layerId: string) {
  if (refuseIfExclusiveEditSession('merging a layer')) return;
  const originLayerIndex = getLayerIndex(layerId);
  const targetLayerIndex = originLayerIndex + 1;
  if (originLayerIndex < 0 || targetLayerIndex >= projectStore.layers.layers.length) return;

  const originLayer = projectStore.layers.layers[originLayerIndex];
  const targetLayer = projectStore.layers.layers[targetLayerIndex];
  if (projectSession.mergeToBelowLayer(originLayer.id, targetLayer.id)) {
    updateFrascoCanvas(`Layer(${originLayer.id}) merged into (${targetLayer.id})`);
    logUserInfo(`Layer "${originLayer.name}" merged into "${targetLayer.name}".`, { label: LOG_LABEL });
  }
}

export function setActiveLayerId(id: string): void {
  const layer = findLayerById(id);
  if (layer) {
    if (!layer.enabled) {
      logUserError('Cannot set inactive layer to active', { label: LOG_LABEL });
      return;
    }
    if (projectStore.layers.state.activeLayerId === id) return;

    if (floatingMoveManager.isMoving()) {
      cancelMove();
      cancelSelection();
    }

    projectSession.setActiveLayerId(id);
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
  projectSession.setLayerSelectionUI(projectStore.layers.state.selectionEnabled, updated);
}

export function resetSelectionState() {
  projectSession.setLayerSelectionUI(false, new Set<string>());
}

export const resetAllLayers = () => {
  if (refuseIfExclusiveEditSession('resetting the layers')) return;
  projectSession.clearAllLayers({ register: false });
  updateFrascoCanvas('Reset all layers');
  fitCanvasInVisibleArea();
};

export const removeLayerFromUser = async (layerId: string, options?: RemoveLayerOptions) => {
  await removeLayersFromUser([layerId], options);
};

export const removeLayersFromUser = async (layerIds?: string[], options?: RemoveLayerOptions) => {
  if (refuseIfExclusiveEditSession('removing a layer')) return;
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
  if (refuseIfExclusiveEditSession('clearing a layer')) return;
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
  if (refuseIfExclusiveEditSession('clearing a layer')) return;
  const name = findLayerById(layerId)?.name ?? layerId;
  if (projectSession.clearLayer(layerId)) {
    updateFrascoCanvas(`Layer(${layerId}) cleared`);
    logUserInfo(`Layer "${name}" cleared.`, { label: LOG_LABEL });
  }
}

export const allLayers = () => projectStore.layers.layers;
export const findLayerById = (id: string) => allLayers().find((layer) => layer.id === id);
export const activeLayer = () => findLayerById(projectStore.layers.state.activeLayerId) || allLayers()[0];
export const activeIndex = () => allLayers().findIndex((layer) => layer.id === projectStore.layers.state.activeLayerId);

export function setBaseLayerColorMode(colorMode: BaseLayerColorMode, customColor?: string) {
  const updatedBaseLayer = changeBaseLayerColor(projectStore.layers.state.baseLayer, colorMode, customColor);
  projectSession.setBaseLayer(updatedBaseLayer);
  updateFrascoCanvas(`BaseLayer color mode changed to ${colorMode}`);
}

export function setBaseLayerCustomColor(customColor: string) {
  const updatedBaseLayer = changeBaseLayerColor(projectStore.layers.state.baseLayer, 'custom', customColor);
  projectSession.setBaseLayer(updatedBaseLayer);
  updateFrascoCanvas(`BaseLayer custom color changed to ${customColor}`);
}

export function selectLayer(layerId: string) {
  if (!findLayerById(layerId)) return;
  const updated = new Set(projectStore.layers.state.selected);
  updated.add(layerId);
  projectSession.setLayerSelectionUI(projectStore.layers.state.selectionEnabled, updated);
}

export function deselectLayer(layerId: string) {
  const updated = new Set(projectStore.layers.state.selected);
  updated.delete(layerId);
  projectSession.setLayerSelectionUI(projectStore.layers.state.selectionEnabled, updated);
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
  if (refuseIfExclusiveEditSession('flipping a layer')) return;
  const targets = getOperationTargetLayerIds(layerIds);
  if (targets.length === 0) {
    logUserWarn('No layer selected for flip.', { label: LOG_LABEL });
    return;
  }

  if (projectSession.flipLayers(targets, { flipX: options?.flipX, flipY: options?.flipY })) {
    updateFrascoCanvas('flip layers');
  }
};

export const flipAllLayer = (options?: { flipX?: boolean; flipY?: boolean }) => {
  if (refuseIfExclusiveEditSession('flipping the canvas')) return;
  const ids = allLayers().map((l) => l.id);
  if (projectSession.flipLayers(ids, { flipX: options?.flipX, flipY: options?.flipY })) {
    updateFrascoCanvas('flip all layers');
  }
};

/**
 * Rotate all layers and canvas 90 degrees in canvas coordinate space ('cw' = clockwise / right, 'ccw' = counter-clockwise / left).
 */
export const rotateAllLayer = (direction: 'cw' | 'ccw') => {
  if (refuseIfExclusiveEditSession('rotating the canvas')) return;
  if (projectSession.rotateCanvas90(direction)) {
    fitCanvasInVisibleArea();
    updateFrascoCanvas('rotate canvas');
  }
};

import { BlendMode, Layer, LayerType, RawPixelData, SparseTileSurface } from '@sledge-pdm/core';
import { normalizeMaxLayerCount } from '~/config/GlobalConfig';
import { projectSession } from '~/engine';
import { logUserInfo, logUserWarn } from '~/features/log/service';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { globalConfig } from '~/stores/GlobalStores';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { updateFrascoCanvas } from '~/webgl/service';
import { getNumberUniqueLayerName } from './model';
import { findLayerById, getOperationTargetLayerIds, NEW_LAYER_PROPS, resetSelectionState } from './service';

const LOG_LABEL = 'LayerActions';

function getMaxLayerCount() {
  return normalizeMaxLayerCount(Number(globalConfig.editor.maxLayerCount));
}

export interface AddLayerOptions {
  initImage?: RawPixelData;
  initSurface?: SparseTileSurface;
  register?: boolean;
  uniqueName?: boolean;
  overrideLayerId?: string;
}

export function addLayer(
  layer: {
    name?: string;
    type?: LayerType;
    enabled?: boolean;
    opacity?: number;
    mode?: BlendMode;
    cutFreeze?: boolean;
  },
  options?: AddLayerOptions
): boolean {
  return addLayerTo(0, layer, options);
}

export function addLayerTo(
  index: number,
  layer: {
    name?: string;
    type?: LayerType;
    enabled?: boolean;
    opacity?: number;
    mode?: BlendMode;
    cutFreeze?: boolean;
  },
  options?: AddLayerOptions
): boolean {
  const { register = true } = options ?? {};
  const maxLayerCount = getMaxLayerCount();

  if (projectStore.layers.layers.length >= maxLayerCount) {
    logUserWarn(`Cannot add more layers. Maximum layer count (${maxLayerCount}) reached.`);
    return false;
  }
  const uniqueName = options?.uniqueName === undefined ? true : options.uniqueName;
  const rawName = layer.name ?? NEW_LAYER_PROPS.name;
  const resolvedName = uniqueName ? getNumberUniqueLayerName(rawName) : rawName;

  const created = projectSession.addLayer(
    index,
    {
      id: options?.overrideLayerId,
      name: resolvedName,
      type: layer.type ?? NEW_LAYER_PROPS.type,
      visible: layer.enabled ?? NEW_LAYER_PROPS.enabled,
      opacity: layer.opacity ?? NEW_LAYER_PROPS.opacity,
      blendMode: layer.mode ?? NEW_LAYER_PROPS.mode,
      cutFreeze: layer.cutFreeze ?? NEW_LAYER_PROPS.cutFreeze,
    },
    {
      initImage: options?.initImage,
      initSurface: options?.initSurface,
      register,
    }
  );
  updateFrascoCanvas(`Layer(${created.id}) added`);
  return true;
}

export interface RemoveLayerOptions {
  register?: boolean;
  preserveActive?: boolean;
}

export function removeLayer(layerId?: string, options?: RemoveLayerOptions) {
  const { register = true, preserveActive = false } = options ?? {};
  if (layerId === undefined) return;
  const toRemove = findLayerById(layerId);
  if (!toRemove) return;

  if (floatingMoveManager.getTargetLayerId() === layerId) {
    floatingMoveManager.cancel();
  }

  const removed = projectSession.removeLayer(toRemove.id, { register, preserveActive });
  if (removed) {
    updateFrascoCanvas(`Layer(${layerId}) removed`);
  }
}

export interface ReorderLayerOptions {
  register?: boolean;
  label?: string;
  icon?: string;
}

export function reorderLayer(fromIndex: number, targetIndex: number, options?: ReorderLayerOptions) {
  const { register = true } = options ?? {};

  const updated = [...projectStore.layers.layers];
  if (fromIndex < 0 || fromIndex >= updated.length) return;
  const clampedTarget = Math.max(0, Math.min(targetIndex, updated.length - 1));
  if (fromIndex === clampedTarget) return;

  const [moved] = updated.splice(fromIndex, 1);
  if (!moved) return;
  updated.splice(clampedTarget, 0, moved);
  const afterOrder = updated.map((l) => l.id);

  if (projectSession.reorderLayers(afterOrder, { register, label: options?.label, icon: options?.icon })) {
    updateFrascoCanvas('Layer reordered');
  }
}

export interface SetLayerPropOptions {
  register?: boolean;
  label?: string;
  icon?: string;
}

export function setLayerProp<K extends keyof Layer>(layerId: string, propName: K, newValue: Layer[K], options?: SetLayerPropOptions) {
  const { register = true } = options ?? {};
  if (propName === 'id') return;
  const layer = findLayerById(layerId);
  if (!layer) return;
  if (layer[propName] === newValue) return;

  const patch: {
    name?: string;
    type?: LayerType;
    visible?: boolean;
    opacity?: number;
    blendMode?: BlendMode;
    cutFreeze?: boolean;
  } = {};
  switch (propName) {
    case 'name':
      patch.name = newValue as string;
      break;
    case 'type':
      patch.type = newValue as LayerType;
      break;
    case 'enabled':
      patch.visible = newValue as boolean;
      break;
    case 'opacity':
      patch.opacity = newValue as number;
      break;
    case 'mode':
      patch.blendMode = newValue as BlendMode;
      break;
    case 'cutFreeze':
      patch.cutFreeze = newValue as boolean;
      break;
  }

  const changed = projectSession.setLayerProps(layerId, patch, { register, label: options?.label, icon: options?.icon });
  if (changed && (propName === 'mode' || propName === 'opacity' || propName === 'enabled' || propName === 'type')) {
    updateFrascoCanvas('Layer props changed');
  }
}

export function toggleLayerVisibility(layerIds?: string[]) {
  const targets = getOperationTargetLayerIds(layerIds);
  if (targets.length === 0) return;
  const shouldEnable = !targets.every((id) => findLayerById(id)?.enabled);
  targets.forEach((id) => setLayerProp(id, 'enabled', shouldEnable));
  logUserInfo(`Layer visibility ${shouldEnable ? 'enabled' : 'disabled'} for ${targets.length} layer(s).`, { label: LOG_LABEL });
  if (targets.length > 0) resetSelectionState();
}

import { BlendMode, type Layer, type RawPixelData, type SparseTileSurface } from '@sledge-pdm/engine';
import { normalizeMaxLayerCount } from '~/config/GlobalConfig';
import { project } from '~/engine';
import { logUserInfo, logUserWarn } from '~/features/log/service';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { globalConfig } from '~/stores/GlobalStores';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { requestCanvasRender } from '~/webgl/service';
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

export interface AddLayerInput {
  name?: string;
  visible?: boolean;
  opacity?: number;
  blendMode?: BlendMode;
}

export function addLayer(layer: AddLayerInput, options?: AddLayerOptions): boolean {
  return addLayerTo(0, layer, options);
}

export function addLayerTo(index: number, layer: AddLayerInput, options?: AddLayerOptions): boolean {
  const { register = true } = options ?? {};
  const maxLayerCount = getMaxLayerCount();

  if (projectStore.layers.layers.length >= maxLayerCount) {
    logUserWarn(`Cannot add more layers. Maximum layer count (${maxLayerCount}) reached.`);
    return false;
  }
  const uniqueName = options?.uniqueName === undefined ? true : options.uniqueName;
  const rawName = layer.name ?? NEW_LAYER_PROPS.name;
  const resolvedName = uniqueName ? getNumberUniqueLayerName(rawName) : rawName;

  const { layer: created } = project.layers.add(
    index,
    {
      id: options?.overrideLayerId,
      name: resolvedName,
      visible: layer.visible ?? NEW_LAYER_PROPS.visible,
      opacity: layer.opacity ?? NEW_LAYER_PROPS.opacity,
      blendMode: layer.blendMode ?? NEW_LAYER_PROPS.blendMode,
    },
    {
      initRgba: options?.initImage,
      initSurface: options?.initSurface,
      register,
    }
  );
  requestCanvasRender(`Layer(${created.id}) added`);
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

  const removed = project.layers.remove(toRemove.id, { register, preserveActive });
  if (removed) {
    requestCanvasRender(`Layer(${layerId}) removed`);
  }
}

export interface ReorderLayerOptions {
  register?: boolean;
  label?: string;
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

  if (project.layers.reorder(afterOrder, { register, label: options?.label, actionKind: 'layer' })) {
    requestCanvasRender('Layer reordered');
  }
}

export type EditableLayerProp = 'name' | 'visible' | 'opacity' | 'blendMode';

export interface SetLayerPropOptions {
  register?: boolean;
  label?: string;
  replaceRevisionId?: string;
}

export function setLayerProp<K extends EditableLayerProp>(
  layerId: string,
  propName: K,
  newValue: Layer[K],
  options?: SetLayerPropOptions
): string | undefined {
  const { register = true } = options ?? {};
  const layer = findLayerById(layerId);
  if (!layer) return undefined;
  if (layer[propName] === newValue) return undefined;

  const patch: Partial<Pick<Layer, EditableLayerProp>> = {
    [propName]: newValue,
  };

  const revisionId = project.layers.setProps(layerId, patch, {
    register,
    label: options?.label,
    replaceRevisionId: options?.replaceRevisionId,
    actionKind: 'layer',
  });
  if (revisionId && (propName === 'blendMode' || propName === 'opacity' || propName === 'visible')) {
    requestCanvasRender('Layer props changed');
  }
  return revisionId;
}

export function toggleLayerVisibility(layerIds?: string[]) {
  const targets = getOperationTargetLayerIds(layerIds);
  if (targets.length === 0) return;
  const shouldShow = !targets.every((id) => findLayerById(id)?.visible);
  targets.forEach((id) => setLayerProp(id, 'visible', shouldShow));
  logUserInfo(`Layer visibility ${shouldShow ? 'enabled' : 'disabled'} for ${targets.length} layer(s).`, { label: LOG_LABEL });
  if (targets.length > 0) resetSelectionState();
}

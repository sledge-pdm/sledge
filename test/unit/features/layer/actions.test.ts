import { BlendMode } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { project } from '~/engine';
import { historyManager } from '~/features/history';
import { setGlobalConfig } from '~/stores/GlobalStores';
import { projectStore } from '~/stores/RuntimeProjectStore';

const mocks = vi.hoisted(() => ({
  logUserInfo: vi.fn(),
  logUserWarn: vi.fn(),
}));

vi.mock('~/features/log/service', () => ({
  logUserInfo: mocks.logUserInfo,
  logUserWarn: mocks.logUserWarn,
}));

import { addLayer, addLayerTo, removeLayer, reorderLayer, setLayerProp, toggleLayerVisibility } from '~/features/layer/actions';

const makeLayer = (id: string, visible: boolean = true) => ({
  id,
  name: id.toUpperCase(),
  visible,
  opacity: 1,
  blendMode: BlendMode.normal,
});

describe('features/layer/actions', () => {
  beforeEach(() => {
    project.io.resetWithLayers([makeLayer('l1', true), makeLayer('l2', false), makeLayer('l3', true)], { width: 4, height: 4 });
    project.layers.setActive('l1');
    project.layers.setSelected(true, new Set(['l1', 'l2']));
    setGlobalConfig('editor', 'maxLayerCount', 64);
    historyManager.clearHistory();

    mocks.logUserInfo.mockReset();
    mocks.logUserWarn.mockReset();
  });

  it('addLayer inserts a layer at index 0 and skips history when register is false', () => {
    const ok = addLayer({ name: 'new layer' }, { register: false });

    expect(ok).toBe(true);
    expect(projectStore.layers.layers[0].name).toBe('new layer');
    expect(historyManager.canUndo()).toBe(false);
  });

  it('addLayerTo inserts at target index and respects uniqueName option', () => {
    const ok = addLayerTo(2, { name: 'L1' }, { uniqueName: false, register: true });

    expect(ok).toBe(true);
    expect(projectStore.layers.layers[2].name).toBe('L1');
    expect(historyManager.canUndo()).toBe(true);
  });

  it('addLayer blocks when configured max layer count is reached', () => {
    setGlobalConfig('editor', 'maxLayerCount', 3);

    const result = addLayer({ name: 'overflow' }, { register: false });

    expect(result).toBe(false);
    expect(projectStore.layers.layers).toHaveLength(3);
    expect(mocks.logUserWarn).toHaveBeenCalledWith('Cannot add more layers. Maximum layer count (3) reached.');
  });

  it('removeLayer is no-op for undefined or unknown id', () => {
    removeLayer(undefined);
    removeLayer('missing');

    expect(projectStore.layers.layers).toHaveLength(3);
    expect(historyManager.canUndo()).toBe(false);
  });

  it('removeLayer removes existing layer', () => {
    removeLayer('l1', { register: false });

    expect(projectStore.layers.layers.map((l) => l.id)).toEqual(['l2', 'l3']);
    expect(historyManager.canUndo()).toBe(false);
  });

  it('reorderLayer reorders layers and no-ops invalid source index', () => {
    reorderLayer(0, 2, { register: true });

    expect(projectStore.layers.layers.map((l) => l.id)).toEqual(['l2', 'l3', 'l1']);
    expect(historyManager.canUndo()).toBe(true);

    historyManager.clearHistory();
    reorderLayer(99, 0, { register: true });
    expect(historyManager.canUndo()).toBe(false);
  });

  it('setLayerProp ignores no-change or missing layer and updates only on change', () => {
    setLayerProp('l1', 'visible', true, { register: true });
    setLayerProp('missing', 'visible', false, { register: true });
    expect(historyManager.canUndo()).toBe(false);

    setLayerProp('l1', 'visible', false, { register: true });
    expect(projectStore.layers.layers[0].visible).toBe(false);
    expect(historyManager.canUndo()).toBe(true);
  });

  it('toggleLayerVisibility updates target layers and clears layer selection state', () => {
    toggleLayerVisibility(['l1', 'l2']);

    expect(projectStore.layers.layers[1].visible).toBe(true);
    expect(projectStore.layers.state.selectionEnabled).toBe(false);
    expect(Array.from(projectStore.layers.state.selected)).toEqual([]);
    expect(mocks.logUserInfo).toHaveBeenCalledTimes(1);
  });
});

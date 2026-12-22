import { BlendMode } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { project } from '~/engine';

const mocks = vi.hoisted(() => ({
  saveEditorStateDebounced: vi.fn(),
  logSystemInfo: vi.fn(),
}));

vi.mock('~/features/io/editor/save', () => ({
  saveEditorStateDebounced: mocks.saveEditorStateDebounced,
}));

vi.mock('~/features/log/service', () => ({
  logSystemInfo: mocks.logSystemInfo,
}));

import {
  getActiveToolCategoryId,
  getCurrentPresetConfig,
  getPresetOf,
  getPrevActiveToolCategoryId,
  getSelectedPresetName,
  getToolCategory,
  isToolAllowedInCurrentLayer,
  setActiveToolCategory,
  updateToolPresetConfig,
} from '~/features/tools/ToolController';
import { setToolStore, toolStore } from '~/stores/EditorStores';

describe('features/tools/ToolController', () => {
  beforeEach(() => {
    setToolStore('activeToolCategory', 'pen');
    setToolStore('prevActiveCategory', undefined);
    setToolStore('presets', 'pen', 'selected', 'default');
    setToolStore('presets', 'pen', 'options', 'default', 'size', 1);
    setToolStore('presets', 'eraser', 'selected', 'default');
    setToolStore('presets', 'eraser', 'options', 'default', 'size', 1);
    project.io.resetWithLayers(
      [
        {
          id: 'layer-1',
          name: 'Layer 1',
          visible: true,
          opacity: 1,
          blendMode: BlendMode.normal,
        },
      ],
      { width: 4, height: 4 }
    );
    project.layers.setActive('layer-1');

    mocks.saveEditorStateDebounced.mockReset();
    mocks.logSystemInfo.mockReset();
  });

  it('returns preset by tool id or category object', () => {
    const category = getToolCategory('pen');

    expect(getPresetOf('pen', 'default')).toEqual(toolStore.presets.pen?.options.default);
    expect(getPresetOf(category, 'default')).toEqual(toolStore.presets.pen?.options.default);
    expect(getPresetOf('move', 'default')).toBeUndefined();
  });

  it('returns selected preset name when available', () => {
    expect(getSelectedPresetName('pen')).toBe('default');
    expect(getSelectedPresetName('move')).toBeUndefined();
  });

  it('returns active/previous tool ids and current preset config', () => {
    expect(getActiveToolCategoryId()).toBe('pen');
    expect(getPrevActiveToolCategoryId()).toBeUndefined();
    expect(getCurrentPresetConfig('pen')).toEqual(expect.objectContaining({ size: 1 }));

    setActiveToolCategory('eraser');
    expect(getActiveToolCategoryId()).toBe('eraser');
    expect(getPrevActiveToolCategoryId()).toBe('pen');
    expect(getCurrentPresetConfig('eraser')).toEqual(expect.objectContaining({ size: 1 }));
  });

  it('updates active tool category and records previous category', () => {
    setActiveToolCategory('eraser');

    expect(toolStore.activeToolCategory).toBe('eraser');
    expect(toolStore.prevActiveCategory).toBe('pen');
    expect(mocks.logSystemInfo).toHaveBeenCalledTimes(1);
  });

  it('skips update when active category is unchanged', () => {
    setActiveToolCategory('pen');

    expect(toolStore.activeToolCategory).toBe('pen');
    expect(toolStore.prevActiveCategory).toBeUndefined();
    expect(mocks.logSystemInfo).not.toHaveBeenCalled();
  });

  it('updates preset config and triggers debounced editor save', () => {
    updateToolPresetConfig('pen', 'default', 'size', 12);

    expect(getCurrentPresetConfig('pen')).toEqual(expect.objectContaining({ size: 12 }));
    expect(mocks.saveEditorStateDebounced).toHaveBeenCalledTimes(1);
  });

  it('returns undefined current preset config for tools without presets', () => {
    expect(getCurrentPresetConfig('move')).toBeUndefined();
  });

  it('checks current layer visible flag for tool availability', () => {
    project.layers.setProps('layer-1', { visible: true }, { register: false });
    expect(isToolAllowedInCurrentLayer()).toBe(true);

    project.layers.setProps('layer-1', { visible: false }, { register: false });
    expect(isToolAllowedInCurrentLayer()).toBe(false);
  });
});

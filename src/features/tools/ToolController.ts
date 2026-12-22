import { saveEditorStateDebounced } from '~/features/io/editor/save';
import { activeLayer } from '~/features/layer';
import { logSystemInfo } from '~/features/log/service';
import { getToolCategories } from '~/features/tools/ToolDefinitions';
import { PresetConfig, ToolCategory, ToolCategoryId } from '~/features/tools/ToolTypes';
import { setToolStore, toolStore } from '~/stores/EditorStores';

export const getToolCategory = (id: ToolCategoryId): ToolCategory => getToolCategories()[id];

export const getActiveToolCategory = (): ToolCategory => getToolCategories()[toolStore.activeToolCategory];

export function getPresetOf(arg: ToolCategoryId | ToolCategory, presetName: string): PresetConfig | undefined {
  const id = typeof arg === 'string' ? arg : arg.id;
  return toolStore.presets[id]?.options[presetName];
}

export function getSelectedPresetName(id: ToolCategoryId): string | undefined {
  return toolStore.presets[id]?.selected;
}

export function getActiveToolCategoryId(): ToolCategoryId {
  return toolStore.activeToolCategory;
}

export function getPrevActiveToolCategoryId(): ToolCategoryId | undefined {
  return toolStore.prevActiveCategory;
}

export function setActiveToolCategory(toolCategory: ToolCategoryId) {
  if (toolStore.activeToolCategory === toolCategory) return;
  logSystemInfo(`tool changed ${toolStore.activeToolCategory} -> ${toolCategory}`, {
    label: 'ToolController',
    debugOnly: true,
  });
  setToolStore('prevActiveCategory', toolStore.activeToolCategory);
  setToolStore('activeToolCategory', toolCategory);
}

export const updateToolPresetConfig = (toolId: ToolCategoryId, presetName: string, key: string, value: any) => {
  setToolStore('presets', toolId, 'options', presetName, key, value);

  saveEditorStateDebounced(['presets']);
};

export const getCurrentPresetConfig = (toolId: ToolCategoryId): Record<string, any> | undefined => {
  const presets = toolStore.presets[toolId];
  if (!presets) return undefined;

  return presets.options[presets.selected];
};

export function isToolAllowedInCurrentLayer(_category?: ToolCategory): boolean {
  return Boolean(activeLayer()?.visible);
}

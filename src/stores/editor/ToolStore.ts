import {
  AutoSelectionPresetConfig,
  DEFAULT_PRESET,
  EraserPresetConfig,
  FillPresetConfig,
  LassoSelectionPresetConfig,
  PenPresetConfig,
  RectSelectionPresetConfig,
  TOOL_CATEGORIES,
  ToolCategoryId,
  ToolPresets,
} from '~/features/tools/ToolTypes';

export type ToolStore = {
  activeToolCategory: ToolCategoryId;
  prevActiveCategory: ToolCategoryId | undefined;
  presets: Partial<Record<ToolCategoryId, ToolPresets>>;
};

export const defaultToolPresets: Partial<Record<ToolCategoryId, ToolPresets>> = {
  [TOOL_CATEGORIES.PEN]: {
    selected: DEFAULT_PRESET,
    options: {
      [DEFAULT_PRESET]: { size: 1, shape: 'circle', opacity: 100 } as PenPresetConfig,
    },
  },
  [TOOL_CATEGORIES.ERASER]: {
    selected: DEFAULT_PRESET,
    options: {
      [DEFAULT_PRESET]: { size: 1, shape: 'circle', opacity: 100 } as EraserPresetConfig,
    },
  },
  [TOOL_CATEGORIES.FILL]: {
    selected: DEFAULT_PRESET,
    options: {
      [DEFAULT_PRESET]: {
        threshold: 0,
        selectionFillMode: 'inside',
      } as FillPresetConfig,
    },
  },
  [TOOL_CATEGORIES.RECT_SELECTION]: {
    selected: DEFAULT_PRESET,
    options: {
      [DEFAULT_PRESET]: {} as RectSelectionPresetConfig,
    },
  },
  [TOOL_CATEGORIES.AUTO_SELECTION]: {
    selected: DEFAULT_PRESET,
    options: {
      [DEFAULT_PRESET]: {
        threshold: 0,
      } as AutoSelectionPresetConfig,
    },
  },
  [TOOL_CATEGORIES.LASSO_SELECTION]: {
    selected: DEFAULT_PRESET,
    options: {
      [DEFAULT_PRESET]: {
        fillMode: 'nonzero',
      } as LassoSelectionPresetConfig,
    },
  },
};

export const defaultToolStore: ToolStore = {
  activeToolCategory: 'pen',
  prevActiveCategory: undefined,
  presets: defaultToolPresets,
};

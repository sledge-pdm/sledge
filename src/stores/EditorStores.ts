// editorStore.tsx
import { createStore, reconcile } from 'solid-js/store';
import { project } from '~/engine';
import { PaletteType } from '~/features/color/palette';
import { ToolCategoryId, ToolPresets } from '~/features/tools/ToolTypes';
import { AppearanceStore, createDefaultAppearanceStore, sanitizeAppearanceStore } from '~/stores/editor/AppearanceStore';
import { ColorStore, defaultColorStore } from '~/stores/editor/ColorStore';
import { IOStore, defaultIOStore } from '~/stores/editor/IOStore';
import { InteractStore, defaultInteractStore } from '~/stores/editor/InteractStore';
import { LogStore, defaultLogStore } from '~/stores/editor/LogStore';
import { ToolStore, defaultToolStore } from '~/stores/editor/ToolStore';
import { LastSettingsStore, defaultLastSettingsStore } from '~/stores/global/LastSettingsStore';
import { FileLocation } from '~/types/FileLocation';

export const initEditorStore = () => {
  const [appearanceStore, setAppearanceStore] = createStore<AppearanceStore>(createDefaultAppearanceStore());
  const [colorStore, setColorStore] = createStore<ColorStore>(structuredClone(defaultColorStore));
  const [ioStore, setIOStore] = createStore<IOStore>(structuredClone(defaultIOStore));
  const [interactStore, setInteractStore] = createStore<InteractStore>(structuredClone(defaultInteractStore));
  const [logStore, setLogStore] = createStore<LogStore>(structuredClone(defaultLogStore));
  const [toolStore, setToolStore] = createStore<ToolStore>(structuredClone(defaultToolStore));
  const [lastSettingsStore, setLastSettingsStore] = createStore<LastSettingsStore>(structuredClone(defaultLastSettingsStore));

  return {
    appearanceStore,
    setAppearanceStore,
    colorStore,
    setColorStore,
    ioStore,
    setIOStore,
    interactStore,
    setInteractStore,
    logStore,
    setLogStore,
    toolStore,
    setToolStore,
    lastSettingsStore,
    setLastSettingsStore,
  };
};

const editorStore = initEditorStore();

export const appearanceStore = editorStore.appearanceStore;
export const setAppearanceStore = editorStore.setAppearanceStore;

export const colorStore = editorStore.colorStore;
export const setColorStore = editorStore.setColorStore;

export const ioStore = editorStore.ioStore;
export const setIOStore = editorStore.setIOStore;

export const interactStore = editorStore.interactStore;
export const setInteractStore = editorStore.setInteractStore;

export const logStore = editorStore.logStore;
export const setLogStore = editorStore.setLogStore;

export const toolStore = editorStore.toolStore;
export const setToolStore = editorStore.setToolStore;

export const lastSettingsStore = editorStore.lastSettingsStore;
export const setLastSettingsStore = editorStore.setLastSettingsStore;

project.history.setPaletteApplier((updates) => {
  for (const u of updates) {
    setColorStore('palettes', u.palette as PaletteType, u.color);
  }
});
project.subscribe((ev) => {
  if (ev.markDirty) {
    setIOStore('projectRevision', (revision) => revision + 1);
  }
});

interface PresetRecord {
  toolId: ToolCategoryId;
  presets: ToolPresets;
}

// Static global state of editor to be stored in appdir.
// Include values so that removing it will not affect any behavior of editor.
// (Also note that this doesn't include any config-related things.)
export interface EditorStateStore {
  appearanceStore: AppearanceStore;
  colorStore: ColorStore;
  lastSettingsStore: LastSettingsStore;
  lastOpenAs: 'project' | 'new_project' | 'image';
  lastPath: FileLocation;
  recentFiles: FileLocation[];
  presets: PresetRecord[];
}

export const getEditorStateStore = (): EditorStateStore => {
  return {
    appearanceStore: appearanceStore,
    colorStore: colorStore,
    lastSettingsStore: lastSettingsStore,
    lastOpenAs: ioStore.openAs,
    lastPath: ioStore.savedLocation,
    recentFiles: ioStore.recentFiles,
    presets: Object.entries(toolStore.presets)
      .filter((entry): entry is [ToolCategoryId, ToolPresets] => entry[1] !== undefined)
      .map(([toolId, presets]) => ({
        toolId,
        presets,
      })),
  };
};

export const loadEditorStateStore = (state: EditorStateStore): EditorStateStore => {
  if (state.appearanceStore) setAppearanceStore(reconcile(sanitizeAppearanceStore(state.appearanceStore)));
  if (state.lastSettingsStore) setLastSettingsStore(state.lastSettingsStore);
  if (state.colorStore) {
    setColorStore({
      currentPalette: state.colorStore.currentPalette ?? defaultColorStore.currentPalette,
      palettes: state.colorStore.palettes ?? structuredClone(defaultColorStore.palettes),
      history: state.colorStore.history ?? [],
    });
  }

  setIOStore('recentFiles', state.recentFiles ?? []);
  state.presets?.forEach((record) => {
    const defaultOption = defaultToolStore.presets[record.toolId]?.options?.['default'];
    const migratedPresets = defaultOption
      ? {
          ...record.presets,
          options: Object.fromEntries(Object.entries(record.presets.options).map(([key, option]) => [key, { ...defaultOption, ...option }])),
        }
      : record.presets;
    setToolStore('presets', record.toolId, migratedPresets);
  });

  // init explorer path on load
  setAppearanceStore('explorerPath', undefined);

  return state;
};

import { createStore } from 'solid-js/store';
import type { ColorSelectionSource, ColorSelectionState } from './types';

export const createDefaultColorSelectionState = (): ColorSelectionState => ({
  isOpen: false,
  isPipetteActive: false,
  target: 'layer',
  mode: 'replace',
  threshold: 0,
  targetColor: [0, 0, 0, 255],
  restoreToolId: undefined,
});

export const [colorSelectionStore, setColorSelectionStore] = createStore<ColorSelectionState>(createDefaultColorSelectionState());

let pipetteSourceSnapshot: ColorSelectionSource | undefined;

export const getColorSelectionPipetteSource = () => pipetteSourceSnapshot;

export const setColorSelectionPipetteSource = (source?: ColorSelectionSource) => {
  pipetteSourceSnapshot = source;
};

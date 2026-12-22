import { createStore } from 'solid-js/store';
import type { ColorSelectionState } from './types';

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

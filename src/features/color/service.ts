// Side-effectful operations / state interactions for color feature
import { colorMatch, RGBA } from '@sledge-pdm/engine';
import { Consts } from '~/Consts';
import { saveEditorStateDebounced } from '~/features/io/editor/save';
import { colorStore, setColorStore } from '~/stores/EditorStores';
import { PaletteType } from './palette';

export const currentColor = (): RGBA => {
  return colorStore.palettes[colorStore.currentPalette];
};

export const getPaletteColor = (type: PaletteType) => {
  return colorStore.palettes[type];
};

export const setCurrentColor = (color: RGBA) => {
  return setColorStore('palettes', colorStore.currentPalette, color);
};

export const setPaletteColor = (palette: PaletteType, color: RGBA) => {
  return setColorStore('palettes', palette, color);
};

export const selectPalette = (palette: PaletteType) => {
  return setColorStore('currentPalette', palette);
};

export const getColorHistory = () => {
  return colorStore.history;
};

interface AddColorHistoryOptions {
  replaceSameColor: boolean;
}

export const addColorHistory = (color: RGBA, options?: AddColorHistoryOptions) => {
  setColorStore('history', (old) => {
    if (options?.replaceSameColor) {
      old = old.filter((c) => !colorMatch(c, color));
    }
    return [color, ...old].slice(0, Consts.maxColorHistoryLength);
  });

  saveEditorStateDebounced(['colorStore']);
};

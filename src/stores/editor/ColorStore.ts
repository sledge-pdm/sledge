import { RGBA } from '@sledge-pdm/engine';
import { PaletteType } from '~/features/color';

export type ColorStore = {
  currentPalette: PaletteType;
  palettes: Record<PaletteType, RGBA>;
  history: RGBA[];
};

export const defaultColorStore: ColorStore = {
  currentPalette: 'primary' as PaletteType,
  palettes: {
    primary: [0, 0, 0, 255],
    secondary: [255, 255, 255, 255],
  },
  history: [],
};

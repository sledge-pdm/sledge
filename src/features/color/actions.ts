import { RGBA, RGBAToHex } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { colorStore } from '~/stores/EditorStores';
import { addColorHistory } from './service';

export interface RegisterColorChangeOptions {
  replaceSameColor: boolean;
}

export function registerColorChange(oldColor: RGBA, newColor: RGBA, options?: RegisterColorChangeOptions) {
  if (
    oldColor === newColor ||
    (oldColor[0] === newColor[0] && oldColor[1] === newColor[1] && oldColor[2] === newColor[2] && oldColor[3] === newColor[3])
  ) {
    return;
  }

  const oldHex = `#${RGBAToHex(oldColor)}`;
  const newHex = `#${RGBAToHex(newColor)}`;
  project.history.recordColorChange({
    palette: colorStore.currentPalette,
    oldColor,
    newColor,
    currentPalettes: colorStore.palettes,
    currentPaletteName: colorStore.currentPalette,
    label: `${oldHex} -> ${newHex}`,
  });

  addColorHistory(newColor, options);
}

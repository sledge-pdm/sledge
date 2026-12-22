import { RGBA, rgbaEqual, RGBAToHex } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { colorStore } from '~/stores/EditorStores';
import { addColorHistory, currentColor, setCurrentColor } from './service';

export interface RegisterColorChangeOptions {
  replaceSameColor: boolean;
}

export function registerColorChange(oldColor: RGBA, newColor: RGBA, options?: RegisterColorChangeOptions) {
  if (oldColor === newColor || rgbaEqual(oldColor, newColor)) {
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

export function commitColorChange(newColor: RGBA, options?: RegisterColorChangeOptions) {
  const oldColor = currentColor();
  registerColorChange(oldColor, newColor, options);
  setCurrentColor(newColor);
}

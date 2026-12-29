import { applyTheme, type Theme, type UserTheme } from '@sledge-pdm/ui';
import { createSignal } from 'solid-js';

const [themeAppliedRev, setThemeAppliedRev] = createSignal(0);

export const getThemeAppliedRev = themeAppliedRev;

export function applyAppTheme(theme: Theme | UserTheme): void {
  applyTheme(theme);
  setThemeAppliedRev((v) => v + 1);
}

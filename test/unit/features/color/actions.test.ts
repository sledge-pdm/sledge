import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  saveEditorStateDebounced: vi.fn(),
}));

vi.mock('~/features/io/editor/save', () => ({
  saveEditorStateDebounced: mocks.saveEditorStateDebounced,
}));

import { projectSession } from '~/engine';
import { registerColorChange } from '~/features/color/actions';
import { PaletteType } from '~/features/color/palette';
import { historyManager } from '~/features/history';
import { colorStore, setColorStore } from '~/stores/EditorStores';
import { defaultColorStore } from '~/stores/editor/ColorStore';

function resetColorState() {
  setColorStore('currentPalette', defaultColorStore.currentPalette);
  setColorStore('palettes', structuredClone(defaultColorStore.palettes));
  setColorStore('swatches', structuredClone(defaultColorStore.swatches));
  setColorStore('history', []);
  setColorStore('currentSwatchName', defaultColorStore.currentSwatchName);
}

describe('features/color/actions', () => {
  beforeEach(() => {
    projectSession.initNewProject({ width: 4, height: 4 });
    resetColorState();
    historyManager.clearHistory();
    mocks.saveEditorStateDebounced.mockReset();
  });

  it('does nothing when old and new colors are identical', () => {
    const color: [number, number, number, number] = [10, 20, 30, 255];

    registerColorChange(color, color);

    expect(historyManager.canUndo()).toBe(false);
    expect(colorStore.history).toEqual([]);
    expect(mocks.saveEditorStateDebounced).not.toHaveBeenCalled();
  });

  it('registers undoable color revision in unified timeline and appends color history', () => {
    setColorStore('currentPalette', PaletteType.secondary);
    const oldColor: [number, number, number, number] = [0, 0, 0, 255];
    const newColor: [number, number, number, number] = [120, 130, 140, 255];
    setColorStore('palettes', PaletteType.secondary, newColor);

    registerColorChange(oldColor, newColor, { replaceSameColor: false });

    expect(historyManager.getUndoStack()).toHaveLength(1);
    expect(colorStore.history[0]).toEqual(newColor);
    expect(mocks.saveEditorStateDebounced).toHaveBeenCalledTimes(1);

    historyManager.undo();
    expect(colorStore.palettes[PaletteType.secondary]).toEqual(oldColor);

    historyManager.redo();
    expect(colorStore.palettes[PaletteType.secondary]).toEqual(newColor);
  });

  it('passes replaceSameColor option through history update behavior', () => {
    const oldColor: [number, number, number, number] = [1, 1, 1, 255];
    const newColor: [number, number, number, number] = [7, 7, 7, 255];
    setColorStore('history', [newColor, [2, 2, 2, 255], newColor]);

    registerColorChange(oldColor, newColor, { replaceSameColor: true });

    expect(colorStore.history).toEqual([newColor, [2, 2, 2, 255]]);
  });
});

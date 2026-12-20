import { BlendMode, LayerType } from '@sledge-pdm/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { projectSession } from '~/engine';
import { historyManager } from '~/features/history/HistoryManager';
import { addLayer, setLayerProp } from '~/features/layer/actions';
import { isProjectChanged, markProjectSaved } from '~/features/project';
import { globalConfig, setGlobalConfig } from '~/stores/GlobalStores';

describe('HistoryManager', () => {
  const initialMax = globalConfig.editor.maxHistoryItemsCount;

  beforeEach(() => {
    projectSession.resetWithLayers(
      [{ id: 'l1', name: 'Layer 1', type: LayerType.Dot, enabled: true, opacity: 1, mode: BlendMode.normal, cutFreeze: false }],
      { width: 4, height: 4 }
    );
    markProjectSaved();
    setGlobalConfig('editor', 'maxHistoryItemsCount', initialMax);
  });

  afterEach(() => {
    setGlobalConfig('editor', 'maxHistoryItemsCount', initialMax);
  });

  it('pushes revisions, clears redo stack, and marks project dirty', () => {
    const listener = vi.fn();
    const unsub = historyManager.onChange(listener);

    addLayer({ name: 'Layer 2' });

    expect(historyManager.getUndoStack()).toHaveLength(1);
    expect(historyManager.getRedoStack()).toHaveLength(0);
    expect(historyManager.canUndo()).toBe(true);
    expect(isProjectChanged()).toBe(true);
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ canUndo: true, canRedo: false }));
    unsub();
  });

  it('moves revisions between undo/redo stacks on undo and redo', () => {
    setLayerProp('l1', 'opacity', 0.5);
    expect(projectSession.getLayer('l1')?.opacity).toBe(0.5);

    historyManager.undo();
    expect(projectSession.getLayer('l1')?.opacity).toBe(1);
    expect(historyManager.getUndoStack()).toHaveLength(0);
    expect(historyManager.getRedoStack()).toHaveLength(1);

    historyManager.redo();
    expect(projectSession.getLayer('l1')?.opacity).toBe(0.5);
    expect(historyManager.getUndoStack()).toHaveLength(1);
    expect(historyManager.getRedoStack()).toHaveLength(0);
  });

  it('trims oldest revision when max history size is reached', () => {
    setGlobalConfig('editor', 'maxHistoryItemsCount', 2);

    setLayerProp('l1', 'opacity', 0.8);
    setLayerProp('l1', 'opacity', 0.6);
    setLayerProp('l1', 'opacity', 0.4);

    expect(historyManager.getUndoStack()).toHaveLength(2);

    historyManager.undo();
    expect(projectSession.getLayer('l1')?.opacity).toBe(0.6);
    historyManager.undo();
    expect(projectSession.getLayer('l1')?.opacity).toBe(0.8);
    expect(historyManager.canUndo()).toBe(false);
  });

  it('clearHistory resets both stacks while preserving current state', () => {
    setLayerProp('l1', 'opacity', 0.3);
    historyManager.undo();

    historyManager.clearHistory();

    expect(historyManager.getUndoStack()).toHaveLength(0);
    expect(historyManager.getRedoStack()).toHaveLength(0);
    expect(historyManager.canUndo()).toBe(false);
    expect(historyManager.canRedo()).toBe(false);
    expect(projectSession.getLayer('l1')?.opacity).toBe(1);
  });
});

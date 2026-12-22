import { BlendMode } from '@sledge-pdm/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { historyRev, project } from '~/engine';
import { addLayer, setLayerProp } from '~/features/layer/actions';
import { isProjectChanged, markProjectSaved } from '~/features/project';
import { globalConfig, setGlobalConfig } from '~/stores/GlobalStores';

describe('project history integration', () => {
  const initialMax = globalConfig.editor.maxHistoryItemsCount;

  beforeEach(() => {
    project.io.resetWithLayers([{ id: 'l1', name: 'Layer 1', visible: true, opacity: 1, blendMode: BlendMode.normal }], { width: 4, height: 4 });
    markProjectSaved();
    setGlobalConfig('editor', 'maxHistoryItemsCount', initialMax);
  });

  afterEach(() => {
    setGlobalConfig('editor', 'maxHistoryItemsCount', initialMax);
  });

  it('pushes revisions, clears redo stack, advances historyRev, and marks project dirty', () => {
    const revBefore = historyRev();

    addLayer({ name: 'Layer 2' });

    expect(project.history.getUndoRevisions()).toHaveLength(1);
    expect(project.history.getRedoRevisions()).toHaveLength(0);
    expect(project.history.canUndo).toBe(true);
    expect(project.history.canRedo).toBe(false);
    expect(isProjectChanged()).toBe(true);
    expect(historyRev()).toBeGreaterThan(revBefore);
  });

  it('moves revisions between undo/redo stacks on undo and redo', () => {
    setLayerProp('l1', 'opacity', 0.5);
    expect(project.layers.get('l1')?.opacity).toBe(0.5);

    project.history.undo();
    expect(project.layers.get('l1')?.opacity).toBe(1);
    expect(project.history.getUndoRevisions()).toHaveLength(0);
    expect(project.history.getRedoRevisions()).toHaveLength(1);

    project.history.redo();
    expect(project.layers.get('l1')?.opacity).toBe(0.5);
    expect(project.history.getUndoRevisions()).toHaveLength(1);
    expect(project.history.getRedoRevisions()).toHaveLength(0);
  });

  it('trims oldest revision when max history size is reached', () => {
    setGlobalConfig('editor', 'maxHistoryItemsCount', 2);

    setLayerProp('l1', 'opacity', 0.8);
    setLayerProp('l1', 'opacity', 0.6);
    setLayerProp('l1', 'opacity', 0.4);

    expect(project.history.getUndoRevisions()).toHaveLength(2);

    project.history.undo();
    expect(project.layers.get('l1')?.opacity).toBe(0.6);
    project.history.undo();
    expect(project.layers.get('l1')?.opacity).toBe(0.8);
    expect(project.history.canUndo).toBe(false);
  });

  it('clear resets both stacks while preserving current state', () => {
    setLayerProp('l1', 'opacity', 0.3);
    project.history.undo();

    project.history.clear();

    expect(project.history.getUndoRevisions()).toHaveLength(0);
    expect(project.history.getRedoRevisions()).toHaveLength(0);
    expect(project.history.canUndo).toBe(false);
    expect(project.history.canRedo).toBe(false);
    expect(project.layers.get('l1')?.opacity).toBe(1);
  });
});

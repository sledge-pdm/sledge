import { BlendMode, LayerType } from '@sledge-pdm/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { projectSession } from '~/engine';
import { historyManager } from '~/features/history/HistoryManager';
import { tryRedo, tryUndo } from '~/features/history/service';
import { setLayerProp } from '~/features/layer/actions';

describe('history service', () => {
  beforeEach(() => {
    projectSession.resetWithLayers(
      [{ id: 'l1', name: 'Layer 1', type: LayerType.Dot, enabled: true, opacity: 1, mode: BlendMode.normal, cutFreeze: false }],
      { width: 4, height: 4 }
    );
    historyManager.clearHistory();
  });

  it('executes silent mutations without history registration when register is false', () => {
    setLayerProp('l1', 'opacity', 0.5, { register: false });

    expect(projectSession.getLayer('l1')?.opacity).toBe(0.5);
    expect(historyManager.getUndoStack()).toHaveLength(0);
  });

  it('tryUndo and tryRedo apply available history revisions', () => {
    setLayerProp('l1', 'opacity', 0.25);
    expect(projectSession.getLayer('l1')?.opacity).toBe(0.25);

    tryUndo();
    expect(historyManager.canRedo()).toBe(true);
    expect(projectSession.getLayer('l1')?.opacity).toBe(1);

    tryRedo();
    expect(historyManager.canUndo()).toBe(true);
    expect(projectSession.getLayer('l1')?.opacity).toBe(0.25);
  });

  it('tryUndo and tryRedo no-op when no history exists', () => {
    expect(historyManager.canUndo()).toBe(false);
    expect(historyManager.canRedo()).toBe(false);

    tryUndo();
    tryRedo();

    expect(historyManager.canUndo()).toBe(false);
    expect(historyManager.canRedo()).toBe(false);
  });
});

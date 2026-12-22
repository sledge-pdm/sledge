import { BlendMode } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { project } from '~/engine';
import { tryRedo, tryUndo } from '~/features/history/service';
import { setLayerProp } from '~/features/layer/actions';

describe('history service', () => {
  beforeEach(() => {
    project.io.resetWithLayers([{ id: 'l1', name: 'Layer 1', visible: true, opacity: 1, blendMode: BlendMode.normal }], { width: 4, height: 4 });
    project.history.clear();
  });

  it('executes silent mutations without history registration when register is false', () => {
    setLayerProp('l1', 'opacity', 0.5, { register: false });

    expect(project.layers.get('l1')?.opacity).toBe(0.5);
    expect(project.history.getUndoRevisions()).toHaveLength(0);
  });

  it('tryUndo and tryRedo apply available history revisions', () => {
    setLayerProp('l1', 'opacity', 0.25);
    expect(project.layers.get('l1')?.opacity).toBe(0.25);

    tryUndo();
    expect(project.history.canRedo).toBe(true);
    expect(project.layers.get('l1')?.opacity).toBe(1);

    tryRedo();
    expect(project.history.canUndo).toBe(true);
    expect(project.layers.get('l1')?.opacity).toBe(0.25);
  });

  it('tryUndo and tryRedo no-op when no history exists', () => {
    expect(project.history.canUndo).toBe(false);
    expect(project.history.canRedo).toBe(false);

    tryUndo();
    tryRedo();

    expect(project.history.canUndo).toBe(false);
    expect(project.history.canRedo).toBe(false);
  });
});

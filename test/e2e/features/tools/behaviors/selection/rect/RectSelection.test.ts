import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { project } from '~/engine';
import { selectionManager } from '~/features/selection/SelectionManager';
import { RectSelection } from '~/features/tools/behaviors/selection/rect/RectSelection';
import { defaultInteractStore } from '~/stores/editor/InteractStore';
import { interactStore, setInteractStore } from '~/stores/EditorStores';
import { disposeWebGLCanvas } from '../../../../../../support/e2e';
import { buildLayer, resetStore, setupWebGL } from '../../../../history/helpers';

const args = (x: number, y: number, event?: PointerEvent) => ({
  layerId: 'layer-1',
  rawPosition: { x, y },
  position: { x, y },
  color: [0, 0, 0, 255] as [number, number, number, number],
  event,
});

describe('RectSelection (e2e)', () => {
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    canvas = setupWebGL();
    resetStore([buildLayer('layer-1')], { width: 4, height: 4 });
    project.history.clear();
    selectionManager.clearAll();
    setInteractStore({ ...defaultInteractStore, selectionEditMode: 'replace' });
  });

  afterEach(() => {
    selectionManager.clearAll();
    project.history.clear();
    disposeWebGLCanvas();
    canvas.remove();
  });

  it('replace drag creates rectangle selection and commits it to back on end', () => {
    const tool = new RectSelection();

    tool.onStart(args(1, 1));
    tool.onMove(args(2, 3));
    expect(selectionManager.getBounds()).toEqual({ x: 1, y: 1, width: 2, height: 3 });

    tool.onEnd(args(2, 3));

    expect(selectionManager.getFront()).toBeUndefined();
    expect(selectionManager.getBounds()).toEqual({ x: 1, y: 1, width: 2, height: 3 });
    expect(project.history.canUndo).toBe(true);
  });

  it('add and subtract modes update existing selection', () => {
    const seed = new Uint8Array(4 * 4);
    seed[0] = 1;
    selectionManager.setBack(seed);
    const tool = new RectSelection();

    tool.onStart(args(2, 2, { shiftKey: true } as PointerEvent));
    tool.onMove(args(3, 3, { shiftKey: true } as PointerEvent));
    tool.onEnd(args(3, 3, { shiftKey: true } as PointerEvent));
    expect(selectionManager.getBounds()).toEqual({ x: 0, y: 0, width: 4, height: 4 });

    tool.onStart(args(3, 3, { altKey: true } as PointerEvent));
    tool.onMove(args(3, 3, { altKey: true } as PointerEvent));
    tool.onEnd(args(3, 3, { altKey: true } as PointerEvent));

    expect(selectionManager.getBack()?.[3 * 4 + 3]).toBe(0);
  });

  it('ctrl-drag uses move mode, commits offset, and restores previous edit mode even if ctrl is released before end', () => {
    const seed = new Uint8Array(4 * 4);
    seed[0] = 1;
    selectionManager.setBack(seed);
    const tool = new RectSelection();

    tool.onStart(args(0, 0, { ctrlKey: true } as PointerEvent));
    tool.onMove(args(2, 1, { ctrlKey: true } as PointerEvent));
    expect(selectionManager.getOffset()).toEqual({ x: 2, y: 1 });
    expect(interactStore.selectionEditMode).toBe('move');

    tool.onEnd(args(2, 1, { ctrlKey: false } as PointerEvent));

    expect(selectionManager.getOffset()).toEqual({ x: 0, y: 0 });
    expect(selectionManager.getBack()?.[1 * 4 + 2]).toBe(1);
    expect(interactStore.selectionEditMode).toBe('replace');
  });

  it('cancel clears front preview in replace mode', () => {
    const tool = new RectSelection();

    tool.onStart(args(1, 1));
    tool.onMove(args(3, 3));
    expect(selectionManager.getBounds()).toEqual({ x: 1, y: 1, width: 3, height: 3 });

    const canceled = tool.onCancel(args(3, 3));

    expect(canceled).toEqual({ shouldUpdate: false });
    expect(selectionManager.getFront()).toBeUndefined();
    expect(selectionManager.getBack()).toBeUndefined();
  });

  it('ctrl-cancel restores previous mode and offset', () => {
    const seed = new Uint8Array(4 * 4);
    seed[0] = 1;
    selectionManager.setBack(seed);
    const tool = new RectSelection();

    tool.onStart(args(0, 0, { ctrlKey: true } as PointerEvent));
    tool.onMove(args(2, 2, { ctrlKey: true } as PointerEvent));
    expect(selectionManager.getOffset()).toEqual({ x: 2, y: 2 });
    expect(interactStore.selectionEditMode).toBe('move');

    const canceled = tool.onCancel(args(2, 2, { ctrlKey: false } as PointerEvent));

    expect(canceled).toEqual({ shouldUpdate: false });
    expect(selectionManager.getOffset()).toEqual({ x: 0, y: 0 });
    expect(interactStore.selectionEditMode).toBe('replace');
    expect(selectionManager.getBack()?.[0]).toBe(1);
  });
});

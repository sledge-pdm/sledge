import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projectSession } from '~/engine';
import { applyEffect } from '~/features/effect/Effects';
import { historyManager, tryUndo } from '~/features/history';
import { clearLayer, mergeToBelowLayer } from '~/features/layer/service';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { selectionManager } from '~/features/selection/SelectionManager';
import SelectionMask from '~/features/selection/SelectionMask';
import { setInteractStore, toolStore } from '~/stores/EditorStores';
import { defaultInteractStore } from '~/stores/editor/InteractStore';
import { disposeWebGLCanvas } from '../../../support/e2e';
import { buildLayer, registerLayers, resetStore, setupWebGL } from '../history/helpers';

const args = (x: number, y: number) => ({
  layerId: 'layer-1',
  rawPosition: { x, y },
  position: { x, y },
  color: [0, 0, 0, 255],
});

type MoveTool = {
  onStart: (args: any) => { shouldUpdate: boolean };
  onMove: (args: any) => { shouldUpdate: boolean };
};

const newMoveTool = () => new (toolStore.tools.move.behavior.constructor as new () => MoveTool)();

/** a 3x2 layer whose top-left pixel is the one every assertion below follows around. */
const RED_TOP_LEFT = () => new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

describe('a move floating while something else edits (e2e)', () => {
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    canvas = setupWebGL();
    resetStore([buildLayer('layer-1')], { width: 3, height: 2 });
    historyManager.clearHistory();
    selectionManager.clearAll();
    floatingMoveManager.cancel();
    setInteractStore({ ...defaultInteractStore });
  });

  afterEach(() => {
    floatingMoveManager.cancel();
    selectionManager.clearAll();
    historyManager.clearHistory();
    disposeWebGLCanvas();
    canvas.remove();
  });

  it('spends the first undo on cancelling the move and the next one on history', () => {
    registerLayers([buildLayer('layer-1')], 3, 2, RED_TOP_LEFT());

    // something in history to undo, so we can tell "the move was cancelled" apart from "nothing happened"
    projectSession.clearLayer('layer-1', { register: true });
    expect(historyManager.canUndo()).toBe(true);
    expect(historyManager.getUndoStack().length).toBe(1);

    const tool = newMoveTool();
    tool.onStart(args(0, 0));
    tool.onMove(args(2, 1));
    expect(floatingMoveManager.isMoving()).toBe(true);

    tryUndo();

    // the move is gone and history has not moved: undoing the clear as well would have done two things to
    // the project for one keypress
    expect(floatingMoveManager.isMoving()).toBe(false);
    expect(historyManager.getUndoStack().length).toBe(1);
    expect(projectSession.readPixelSync('layer-1', 0, 0)).toEqual([0, 0, 0, 0]);

    tryUndo();

    expect(historyManager.getUndoStack().length).toBe(0);
    expect(projectSession.readPixelSync('layer-1', 0, 0)).toEqual([255, 0, 0, 255]);
  });

  it('keeps an edit that landed on the layer while the move was floating', () => {
    registerLayers([buildLayer('layer-1')], 3, 2, RED_TOP_LEFT());

    const selection = new SelectionMask(3, 2);
    selection.setFlag({ x: 0, y: 0 }, 1);
    selectionManager.setBack(selection);

    const tool = newMoveTool();
    tool.onStart(args(0, 0));
    tool.onMove(args(1, 0));

    // reach past the guard the way an unguarded path would, so this stays a test of the commit itself:
    // the commit composes over the current committed surface, preserving anything written in between.
    const edited = RED_TOP_LEFT();
    // top-down (x=2, y=0) -> index 2
    edited[2 * 4 + 0] = 0;
    edited[2 * 4 + 1] = 255;
    edited[2 * 4 + 2] = 0;
    edited[2 * 4 + 3] = 255;
    projectSession.replaceLayerPixels('layer-1', edited, { register: true });
    expect(projectSession.readPixelSync('layer-1', 2, 0)).toEqual([0, 255, 0, 255]);

    floatingMoveManager.commit();

    // the moved pixel landed where it was dragged to...
    expect(projectSession.readPixelSync('layer-1', 1, 0)).toEqual([255, 0, 0, 255]);
    // ...and the pixel written while it floated is still there
    expect(projectSession.readPixelSync('layer-1', 2, 0)).toEqual([0, 255, 0, 255]);
  });

  it('turns down an effect rather than letting the commit undo it', () => {
    registerLayers([buildLayer('layer-1')], 3, 2, RED_TOP_LEFT());

    const tool = newMoveTool();
    tool.onStart(args(0, 0));
    tool.onMove(args(1, 1));

    const applied = applyEffect('layer-1', 'invert', { kind: 'invert' });

    expect(applied).toBe(false);
    expect(projectSession.readPixelSync('layer-1', 0, 0)).toEqual([255, 0, 0, 255]);
  });

  it('turns down a layer clear while a move is floating', () => {
    registerLayers([buildLayer('layer-1')], 3, 2, RED_TOP_LEFT());

    const tool = newMoveTool();
    tool.onStart(args(0, 0));
    tool.onMove(args(1, 1));

    // clearLayer is the entry the keyboard shortcut and the layer panel both reach
    clearLayer('layer-1');

    expect(projectSession.readPixelSync('layer-1', 0, 0)).toEqual([255, 0, 0, 255]);
  });

  it('turns down a merge down while a move is floating', () => {
    const l1 = buildLayer('layer-1');
    const l2 = buildLayer('layer-2');
    resetStore([l1, l2], { width: 3, height: 2 });
    registerLayers([l1], 3, 2, RED_TOP_LEFT());
    registerLayers([l2], 3, 2, new Uint8ClampedArray(3 * 2 * 4));

    const tool = newMoveTool();
    tool.onStart(args(0, 0));
    tool.onMove(args(1, 1));
    const entriesBefore = historyManager.getUndoStack().length;

    mergeToBelowLayer('layer-1');

    expect(historyManager.getUndoStack().length).toBe(entriesBefore);
    expect(floatingMoveManager.isMoving()).toBe(true);
  });

  it('comes to rest when the layer it was lifted from is gone', () => {
    const l1 = buildLayer('layer-1');
    const l2 = buildLayer('layer-2');
    resetStore([l1, l2], { width: 3, height: 2 });
    registerLayers([l1], 3, 2, RED_TOP_LEFT());

    const tool = newMoveTool();
    tool.onStart(args(0, 0));
    tool.onMove(args(1, 1));
    expect(floatingMoveManager.isMoving()).toBe(true);

    projectSession.removeLayer('layer-1', { register: false });

    // commit must reset cleanly instead of leaving the move floating over a missing layer
    floatingMoveManager.commit();

    expect(floatingMoveManager.isMoving()).toBe(false);
    expect(floatingMoveManager.getTargetLayerId()).toBeUndefined();
    expect(floatingMoveManager.getFloatingBuffer()).toBeUndefined();
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { project } from '~/engine';
import { selectionManager } from '~/features/selection/SelectionManager';

describe('SelectionManager', () => {
  beforeEach(() => {
    project.io.initNew({ width: 4, height: 4 });
    selectionManager.clearAll();
  });

  it('prefers front selection over back selection', () => {
    const back = buildMask(4, 4, [{ x: 0, y: 0 }]);
    const front = buildMask(4, 4, [{ x: 1, y: 1 }]);

    selectionManager.setBack(back);
    selectionManager.setFront(front);

    expect(selectionManager.getSelection()).toBe(front);
  });

  it('commitOffset moves current mask in project.selection and clears offset', () => {
    project.io.initNew({ width: 3, height: 3 });
    const back = buildMask(3, 3, [{ x: 1, y: 1 }]);
    selectionManager.setBack(back);
    selectionManager.setOffset({ x: 1, y: -1 });

    selectionManager.commitOffset();

    const raw = selectionManager.getBack();
    expect(raw?.[0 * 3 + 2]).toBe(1);
    expect(project.selection.getBinaryMask()?.[0 * 3 + 2]).toBe(1);
    expect(selectionManager.getOffset()).toEqual({ x: 0, y: 0 });
  });

  it('commitFrontToBack commits preview selection to project.selection', () => {
    project.io.initNew({ width: 3, height: 3 });
    const front = buildMask(3, 3, [{ x: 2, y: 2 }]);
    selectionManager.setFront(front);

    selectionManager.commitFrontToBack({ label: 'select' });

    expect(selectionManager.getFront()).toBeUndefined();
    expect(selectionManager.getBack()).toEqual(front);
    expect(selectionManager.getBounds()).toEqual({ x: 2, y: 2, width: 1, height: 1 });
  });

  it('reflects direct project.selection mutations and history undo/redo as single source of truth', () => {
    const mask = new Uint8Array(4 * 4);
    mask[1 * 4 + 2] = 1;
    project.selection.set(mask, { register: true, label: 'select' });

    expect(selectionManager.hasSelection()).toBe(true);
    expect(selectionManager.getBounds()).toEqual({ x: 2, y: 1, width: 1, height: 1 });

    project.selection.invert({ register: true });
    expect(selectionManager.getBack()?.[1 * 4 + 2]).toBe(0);
    expect(selectionManager.getBack()?.[0]).toBe(1);

    project.history.undo();
    expect(selectionManager.getBack()?.[1 * 4 + 2]).toBe(1);
    expect(selectionManager.getBack()?.[0]).toBe(0);
  });

  it('clearFront and clearAll clear selection state', () => {
    project.io.initNew({ width: 2, height: 2 });
    const back = buildMask(2, 2, [{ x: 0, y: 0 }]);
    const front = buildMask(2, 2, [{ x: 1, y: 1 }]);
    selectionManager.setBack(back);
    selectionManager.setFront(front);
    selectionManager.setOffset({ x: 1, y: 1 });

    selectionManager.clearFront();
    expect(selectionManager.getFront()).toBeUndefined();
    expect(selectionManager.getBack()).toEqual(back);
    expect(selectionManager.getOffset()).toEqual({ x: 0, y: 0 });

    selectionManager.clearAll();
    expect(selectionManager.getBack()).toBeUndefined();
    expect(selectionManager.getFront()).toBeUndefined();
    expect(project.selection.hasSelection).toBe(false);
  });
});

function buildMask(width: number, height: number, points: Array<{ x: number; y: number }>): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (const p of points) {
    mask[p.y * width + p.x] = 1;
  }
  return mask;
}

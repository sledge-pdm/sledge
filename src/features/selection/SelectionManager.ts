import { applyMaskOffset, type Size2D, type Vec2 } from '@sledge-pdm/engine';
import { project } from '~/engine';
import SelectionMask from './SelectionMask';

export type SelectionUpdateType = 'front' | 'back' | 'both';
type SelectionListener = (payload: { type: SelectionUpdateType }) => void;

class SelectionManager {
  private front: SelectionMask | undefined;
  private back: SelectionMask | undefined;
  private offset: Vec2 = { x: 0, y: 0 };
  private listeners = new Set<SelectionListener>();
  private syncingFromProject = false;

  constructor() {
    this.front = undefined;
    this.back = undefined;

    project.subscribe((ev) => {
      if (this.syncingFromProject) return;
      if (ev.selectionChanged || ev.kind === 'load' || ev.kind === 'undo' || ev.kind === 'redo') {
        this.syncFromProject();
      }
    });
  }

  private syncFromProject(): void {
    const size = project.canvas.size;
    const raw = project.selection.getBinaryMask();
    this.front = undefined;
    this.offset = { x: 0, y: 0 };
    if (raw && size.width > 0 && size.height > 0) {
      const mask = new SelectionMask(size.width, size.height, raw);
      this.back = mask.isCleared() ? undefined : mask;
    } else {
      this.back = undefined;
    }
    this.emitChange('both');
  }

  private pushBackToProject(mask: SelectionMask | undefined, options?: { register?: boolean; label?: string }): void {
    const normalized = mask && !mask.isCleared() ? mask.getMask() : undefined;
    this.syncingFromProject = true;
    try {
      project.selection.set(normalized, {
        register: options?.register ?? false,
        label: options?.label,
        actionKind: 'selection',
      });
    } finally {
      this.syncingFromProject = false;
    }
  }

  getFront() {
    return this.front;
  }

  getBack() {
    return this.back;
  }

  setFront(mask: SelectionMask | undefined) {
    this.front = mask;
    this.emitChange('front');
  }

  setBack(mask: SelectionMask | undefined) {
    this.back = mask && !mask.isCleared() ? mask : undefined;
    this.pushBackToProject(this.back, { register: false });
    this.emitChange('back');
  }

  commitBack(mask: SelectionMask | undefined, options?: { label?: string }) {
    const normalized = mask && !mask.isCleared() ? mask : undefined;
    this.front = undefined;
    this.back = normalized;
    this.clearOffset();
    this.pushBackToProject(normalized, { register: true, label: options?.label });
    this.emitChange('both');
  }

  commitFrontToBack(options?: { label?: string }) {
    this.commitBack(this.front, options);
  }

  getSelection(): SelectionMask | undefined {
    if (this.front) return this.front;
    return this.back;
  }

  getOffset() {
    return this.offset;
  }

  setOffset(offset: Vec2) {
    this.offset = offset;
    this.emitChange(this.front ? 'front' : 'back');
  }

  shiftOffset(delta: Vec2) {
    this.offset = { x: this.offset.x + delta.x, y: this.offset.y + delta.y };
    this.emitChange(this.front ? 'front' : 'back');
  }

  clearOffset() {
    this.offset = { x: 0, y: 0 };
  }

  commitOffset() {
    const target = this.back ?? this.front;
    if (!target) {
      this.clearOffset();
      return;
    }
    if (this.offset.x === 0 && this.offset.y === 0) return;

    const width = target.getWidth();
    const height = target.getHeight();
    const newMask = new Uint8Array(applyMaskOffset(target.getMask(), width, height, this.offset.x, this.offset.y));
    target.setMask(newMask);
    this.clearOffset();
    if (target === this.back) {
      this.pushBackToProject(this.back, { register: false });
    }
    this.emitChange(this.front ? 'front' : 'back');
  }

  getBoundBox() {
    return this.front?.getBoundBox() ?? this.back?.getBoundBox();
  }

  hasSelection() {
    const mask = this.front ?? this.back;
    if (!mask) return false;
    return !mask.isCleared();
  }

  resize(size: Size2D) {
    this.front?.changeSize(size);
    this.back?.changeSize(size);
    this.clearOffset();
    this.pushBackToProject(this.back, { register: false });
    this.emitChange('both');
  }

  applyFrontToBack() {
    this.back = this.front && !this.front.isCleared() ? this.front : undefined;
    this.front = undefined;
    this.pushBackToProject(this.back, { register: false });
    this.emitChange('both');
  }

  clearFront() {
    this.front = undefined;
    this.clearOffset();
    this.emitChange('front');
  }

  clearBack() {
    this.back = undefined;
    this.clearOffset();
    this.pushBackToProject(undefined, { register: false });
    this.emitChange('back');
  }

  clearAll() {
    this.front = undefined;
    this.back = undefined;
    this.clearOffset();
    this.pushBackToProject(undefined, { register: false });
    this.emitChange('both');
  }

  subscribe(listener: SelectionListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChange(type: SelectionUpdateType) {
    for (const listener of this.listeners) {
      listener({ type });
    }
  }
}

export const selectionManager = new SelectionManager();

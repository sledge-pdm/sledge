import { Size2D, Vec2 } from '@sledge-pdm/core';
import { projectSession } from '~/engine';
import { apply_mask_offset } from '~/utils/wasm';
import SelectionMask from './SelectionMask';

export type SelectionUpdateType = 'front' | 'back' | 'both';
type SelectionListener = (payload: { type: SelectionUpdateType }) => void;

class SelectionManager {
  // NOTE: "Empty mask" should be undefined as much as possible
  // preview (temporary, not in history)
  private front: SelectionMask | undefined;
  // committed (projected from ProjectSession.getState().selection)
  private back: SelectionMask | undefined;
  private offset: Vec2 = { x: 0, y: 0 };
  private listeners = new Set<SelectionListener>();
  private syncingFromSession = false;

  constructor() {
    this.front = undefined;
    this.back = undefined;

    projectSession.subscribe((ev) => {
      if (this.syncingFromSession) return;
      if (ev.selectionChanged || ev.kind === 'load' || ev.kind === 'undo' || ev.kind === 'redo') {
        this.syncFromSession();
      }
    });
  }

  private syncFromSession(): void {
    const state = projectSession.getState();
    const raw = projectSession.getSelectionMask01();
    this.front = undefined;
    this.offset = { x: 0, y: 0 };
    if (raw && state.canvasSize.width > 0 && state.canvasSize.height > 0) {
      const mask = new SelectionMask(state.canvasSize.width, state.canvasSize.height, raw);
      this.back = mask.isCleared() ? undefined : mask;
    } else {
      this.back = undefined;
    }
    this.emitChange('both');
  }

  private pushBackToSession(mask: SelectionMask | undefined, options?: { register?: boolean; label?: string; icon?: string }): void {
    const normalized = mask && !mask.isCleared() ? mask.getMask() : undefined;
    this.syncingFromSession = true;
    try {
      projectSession.setSelectionMask(normalized, {
        register: options?.register ?? false,
        label: options?.label,
        icon: options?.icon,
      });
    } finally {
      this.syncingFromSession = false;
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

  /** Update committed selection silently (without pushing a history revision). */
  setBack(mask: SelectionMask | undefined) {
    this.back = mask && !mask.isCleared() ? mask : undefined;
    this.pushBackToSession(this.back, { register: false });
    this.emitChange('back');
  }

  /** Commit a new selection mask as a single undoable revision on ProjectSession. */
  commitBack(mask: SelectionMask | undefined, options?: { label?: string; icon?: string }) {
    const normalized = mask && !mask.isCleared() ? mask : undefined;
    this.front = undefined;
    this.back = normalized;
    this.clearOffset();
    this.pushBackToSession(normalized, { register: true, label: options?.label, icon: options?.icon });
    this.emitChange('both');
  }

  /** Commit current front preview mask to back as a single undoable revision. */
  commitFrontToBack(options?: { label?: string; icon?: string }) {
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
    const newMask = new Uint8Array(apply_mask_offset(target.getMask(), width, height, this.offset.x, this.offset.y));
    target.setMask(newMask);
    this.clearOffset();
    if (target === this.back) {
      this.pushBackToSession(this.back, { register: false });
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
    this.pushBackToSession(this.back, { register: false });
    this.emitChange('both');
  }

  applyFrontToBack() {
    this.back = this.front && !this.front.isCleared() ? this.front : undefined;
    this.front = undefined;
    this.pushBackToSession(this.back, { register: false });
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
    this.pushBackToSession(undefined, { register: false });
    this.emitChange('back');
  }

  clearAll() {
    this.front = undefined;
    this.back = undefined;
    this.clearOffset();
    this.pushBackToSession(undefined, { register: false });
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

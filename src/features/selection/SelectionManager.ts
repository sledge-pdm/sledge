import { applyMaskOffset, type Size2D, type SparseTileSurface, type Vec2 } from '@sledge-pdm/engine';
import { project } from '~/engine';
import SelectionMask, { type BoundBox } from './SelectionMask';

export type SelectionUpdateType = 'front' | 'back' | 'both';
type SelectionListener = (payload: { type: SelectionUpdateType }) => void;

class SelectionManager {
  private front: SelectionMask | undefined;
  private offset: Vec2 = { x: 0, y: 0 };
  private cachedBack: SelectionMask | undefined;
  private cachedBackSurface: SparseTileSurface | null | undefined;
  private cachedBackSize: Size2D | undefined;
  private listeners = new Set<SelectionListener>();

  constructor() {
    project.subscribe((ev) => {
      if (ev.selectionChanged || ev.kind === 'load' || ev.kind === 'undo' || ev.kind === 'redo') {
        this.front = undefined;
        this.offset = { x: 0, y: 0 };
        this.invalidateBackCache();
        this.emitChange('both');
      }
    });
  }

  private invalidateBackCache(): void {
    this.cachedBack = undefined;
    this.cachedBackSurface = undefined;
    this.cachedBackSize = undefined;
  }

  getFront(): SelectionMask | undefined {
    return this.front;
  }

  getBack(): SelectionMask | undefined {
    const surface = project.selection.getSurface();
    const size = project.canvas.size;
    if (!surface || size.width <= 0 || size.height <= 0) {
      this.cachedBackSurface = null;
      this.cachedBackSize = size;
      this.cachedBack = undefined;
      return undefined;
    }
    if (this.cachedBackSurface === surface && this.cachedBackSize?.width === size.width && this.cachedBackSize?.height === size.height) {
      return this.cachedBack;
    }

    const raw = project.selection.getBinaryMask();
    this.cachedBackSurface = surface;
    this.cachedBackSize = size;
    if (!raw) {
      this.cachedBack = undefined;
      return undefined;
    }
    const mask = new SelectionMask(size.width, size.height, raw);
    this.cachedBack = mask.isCleared() ? undefined : mask;
    return this.cachedBack;
  }

  setFront(mask: SelectionMask | undefined): void {
    this.front = mask;
    this.emitChange('front');
  }

  setBack(mask: SelectionMask | undefined): void {
    const normalized = mask && !mask.isCleared() ? mask.getMask() : undefined;
    const rev = project.selection.set(normalized, { register: false, actionKind: 'selection' });
    if (rev === undefined && (this.front !== undefined || this.offset.x !== 0 || this.offset.y !== 0)) {
      this.front = undefined;
      this.clearOffset();
      this.emitChange('both');
    }
  }

  commitBack(mask: SelectionMask | undefined, options?: { label?: string }): void {
    const hadTransient = this.front !== undefined || this.offset.x !== 0 || this.offset.y !== 0;
    this.front = undefined;
    this.clearOffset();
    const normalized = mask && !mask.isCleared() ? mask.getMask() : undefined;
    const rev = project.selection.set(normalized, {
      register: true,
      label: options?.label,
      actionKind: 'selection',
    });
    if (rev === undefined && hadTransient) {
      this.emitChange('both');
    }
  }

  commitFrontToBack(options?: { label?: string }): void {
    this.commitBack(this.front, options);
  }

  getSelection(): SelectionMask | undefined {
    return this.front ?? this.getBack();
  }

  getOffset(): Vec2 {
    return this.offset;
  }

  setOffset(offset: Vec2): void {
    this.offset = offset;
    this.emitChange(this.front ? 'front' : 'back');
  }

  shiftOffset(delta: Vec2): void {
    this.offset = { x: this.offset.x + delta.x, y: this.offset.y + delta.y };
    this.emitChange(this.front ? 'front' : 'back');
  }

  clearOffset(): void {
    this.offset = { x: 0, y: 0 };
  }

  commitOffset(): void {
    const back = this.getBack();
    const target = back ?? this.front;
    if (!target) {
      this.clearOffset();
      return;
    }
    if (this.offset.x === 0 && this.offset.y === 0) return;

    const width = target.getWidth();
    const height = target.getHeight();
    const newMask = new Uint8Array(applyMaskOffset(target.getMask(), width, height, this.offset.x, this.offset.y));
    this.clearOffset();
    if (back) {
      const rev = project.selection.set(newMask, { register: false, actionKind: 'selection' });
      if (rev === undefined) {
        this.emitChange('back');
      }
    } else if (this.front) {
      this.front.setMask(newMask);
      this.emitChange('front');
    }
  }

  getBoundBox(): BoundBox | undefined {
    if (this.front) return this.front.getBoundBox();
    const bounds = project.selection.getBounds();
    if (!bounds) return undefined;
    return {
      left: bounds.x,
      top: bounds.y,
      right: bounds.x + bounds.width - 1,
      bottom: bounds.y + bounds.height - 1,
    };
  }

  hasSelection(): boolean {
    if (this.front) return !this.front.isCleared();
    return project.selection.hasSelection;
  }

  applyFrontToBack(): void {
    const hadFront = this.front !== undefined;
    const next = this.front && !this.front.isCleared() ? this.front.getMask() : undefined;
    this.front = undefined;
    const rev = project.selection.set(next, { register: false, actionKind: 'selection' });
    if (rev === undefined && hadFront) {
      this.emitChange('both');
    }
  }

  clearFront(): void {
    this.front = undefined;
    this.clearOffset();
    this.emitChange('front');
  }

  clearBack(): void {
    const hadOffset = this.offset.x !== 0 || this.offset.y !== 0;
    this.clearOffset();
    const rev = project.selection.set(undefined, { register: false, actionKind: 'selection' });
    if (rev === undefined && hadOffset) {
      this.emitChange('back');
    }
  }

  clearAll(): void {
    const hadTransient = this.front !== undefined || this.offset.x !== 0 || this.offset.y !== 0;
    this.front = undefined;
    this.clearOffset();
    const rev = project.selection.set(undefined, { register: false, actionKind: 'selection' });
    if (rev === undefined && hadTransient) {
      this.emitChange('both');
    }
  }

  subscribe(listener: SelectionListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChange(type: SelectionUpdateType): void {
    for (const listener of this.listeners) {
      listener({ type });
    }
  }
}

export const selectionManager = new SelectionManager();

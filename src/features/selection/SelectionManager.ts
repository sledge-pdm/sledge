import { applyMaskOffset, computeMaskBounds, hasMaskPixels, type Rect2D, type Size2D, type SparseTileSurface, type Vec2 } from '@sledge-pdm/engine';
import { createSignal } from 'solid-js';
import { project } from '~/engine';

export type SelectionUpdateType = 'front' | 'back' | 'both';
type SelectionListener = (payload: { type: SelectionUpdateType }) => void;

class SelectionManager {
  private front: Uint8Array | undefined;
  private offset: Vec2 = { x: 0, y: 0 };
  private cachedBack: Uint8Array | undefined;
  private cachedBackSurface: SparseTileSurface | null | undefined;
  private cachedBackSize: Size2D | undefined;
  private maskVersion = 0;
  private listeners = new Set<SelectionListener>();
  private readonly selectionSignal = createSignal(0);

  constructor() {
    project.subscribe((ev) => {
      if (ev.selectionChanged || ev.kind === 'load' || ev.kind === 'undo' || ev.kind === 'redo') {
        this.front = undefined;
        this.offset = { x: 0, y: 0 };
        this.invalidateBackCache();
        this.maskVersion++;
        this.emitChange('both');
      }
    });
  }

  private invalidateBackCache(): void {
    this.cachedBack = undefined;
    this.cachedBackSurface = undefined;
    this.cachedBackSize = undefined;
  }

  getMaskVersion(): number {
    return this.maskVersion;
  }

  getFront(): Uint8Array | undefined {
    return this.front;
  }

  getBack(): Uint8Array | undefined {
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
    this.cachedBack = raw && hasMaskPixels(raw) ? raw : undefined;
    return this.cachedBack;
  }

  setFront(mask: Uint8Array | undefined): void {
    this.front = mask;
    this.maskVersion++;
    this.emitChange('front');
  }

  setBack(mask: Uint8Array | undefined): void {
    const normalized = mask && hasMaskPixels(mask) ? mask : undefined;
    const rev = project.selection.set(normalized, { register: false, actionKind: 'selection' });
    if (rev === undefined && (this.front !== undefined || this.offset.x !== 0 || this.offset.y !== 0)) {
      this.front = undefined;
      this.offset = { x: 0, y: 0 };
      this.maskVersion++;
      this.emitChange('both');
    }
  }

  commitBack(mask: Uint8Array | undefined, options?: { label?: string }): void {
    const hadTransient = this.front !== undefined || this.offset.x !== 0 || this.offset.y !== 0;
    this.front = undefined;
    this.offset = { x: 0, y: 0 };
    const normalized = mask && hasMaskPixels(mask) ? mask : undefined;
    const rev = project.selection.set(normalized, {
      register: true,
      label: options?.label,
      actionKind: 'selection',
    });
    if (rev === undefined && hadTransient) {
      this.maskVersion++;
      this.emitChange('both');
    }
  }

  commitFrontToBack(options?: { label?: string }): void {
    this.commitBack(this.front, options);
  }

  getSelection(): Uint8Array | undefined {
    return this.front ?? this.getBack();
  }

  getOffset(): Vec2 {
    return this.offset;
  }

  setOffset(offset: Vec2): void {
    this.offset = offset;
    this.emitChange(this.front ? 'front' : 'back');
  }

  clearOffset(): void {
    this.offset = { x: 0, y: 0 };
  }

  commitOffset(): void {
    const back = this.getBack();
    const target = back ?? this.front;
    if (!target) {
      this.offset = { x: 0, y: 0 };
      return;
    }
    if (this.offset.x === 0 && this.offset.y === 0) return;

    const { width, height } = project.canvas.size;
    const shifted = applyMaskOffset(target, width, height, this.offset.x, this.offset.y);
    const normalized = hasMaskPixels(shifted) ? shifted : undefined;
    this.offset = { x: 0, y: 0 };
    if (back) {
      const rev = project.selection.set(normalized, { register: false, actionKind: 'selection' });
      if (rev === undefined) {
        this.maskVersion++;
        this.emitChange('back');
      }
    } else if (this.front) {
      this.front = normalized;
      this.maskVersion++;
      this.emitChange('front');
    }
  }

  getBounds(): Rect2D | undefined {
    if (this.front) {
      const { width, height } = project.canvas.size;
      return computeMaskBounds(this.front, width, height);
    }
    return project.selection.getBounds();
  }

  hasSelection(): boolean {
    this.selectionSignal[0]();
    if (this.front) return hasMaskPixels(this.front);
    return project.selection.hasSelection;
  }

  clearFront(): void {
    const hadFront = this.front !== undefined || this.offset.x !== 0 || this.offset.y !== 0;
    this.front = undefined;
    this.offset = { x: 0, y: 0 };
    if (hadFront) {
      this.maskVersion++;
      this.emitChange('front');
    }
  }

  clearAll(): void {
    const hadTransient = this.front !== undefined || this.offset.x !== 0 || this.offset.y !== 0;
    this.front = undefined;
    this.offset = { x: 0, y: 0 };
    const rev = project.selection.set(undefined, { register: false, actionKind: 'selection' });
    if (rev === undefined && hadTransient) {
      this.maskVersion++;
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
    this.selectionSignal[1]((v) => v + 1);
    for (const listener of this.listeners) {
      listener({ type });
    }
  }
}

export const selectionManager = new SelectionManager();

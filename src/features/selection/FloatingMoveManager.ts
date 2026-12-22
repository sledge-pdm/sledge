import { applyMaskOffset, FloatingMove, type Rect2D, type Vec2 } from '@sledge-pdm/engine';
import { createSignal } from 'solid-js';
import { VERBOSE_LOG_ENABLED } from '~/Consts';
import { project, setActiveFloatingMove } from '~/engine';
import { logSystemError, logSystemInfo } from '~/features/log/service';
import { perfCollector, type PerfOpHandle } from '~/features/perf';
import { selectionManager } from '~/features/selection/SelectionManager';
import { requestCanvasRender } from '~/webgl/service';

type FloatingMoveListener = () => void;

export interface StartFloatingMoveParams {
  targetLayerId: string;
  buffer: Uint8ClampedArray;
  width: number;
  height: number;
  origin?: Vec2;
  offset?: Vec2;
  liftedMask?: Uint8Array;
}

class FloatingMoveManager {
  private readonly LOG_LABEL = 'FloatingMoveManager';

  private floatingMove: FloatingMove | undefined = undefined;
  private liftedMask: Uint8Array | undefined = undefined;
  private listeners = new Set<FloatingMoveListener>();
  private readonly movingSignal = createSignal(false);
  private perfOp: PerfOpHandle | null = null;
  private perfMoveCount = 0;

  public isMoving(): boolean {
    return this.movingSignal[0]();
  }

  public getMove(): FloatingMove | undefined {
    return this.floatingMove;
  }

  public getTargetLayerId(): string | undefined {
    return this.floatingMove?.targetLayerId;
  }

  public getFloatingMask(): Uint8Array | undefined {
    return this.liftedMask;
  }

  public getFloatingBounds(): Rect2D | undefined {
    const move = this.floatingMove;
    if (!move) return undefined;
    return {
      x: move.origin.x,
      y: move.origin.y,
      width: move.floatingSize.width,
      height: move.floatingSize.height,
    };
  }

  public getOffset(): Vec2 | undefined {
    return this.floatingMove?.getOffset();
  }

  private requestFrame(): void {
    requestCanvasRender('floating-move');
    this.emitChange();
  }

  public startMove(params: StartFloatingMoveParams): void {
    const canvasSize = project.canvas.size;
    if (!canvasSize.width || !canvasSize.height) return;
    if (!project.layers.get(params.targetLayerId)) return;

    const origin = params.origin ? { x: params.origin.x, y: params.origin.y } : { x: 0, y: 0 };
    const offset = params.offset ? { x: params.offset.x, y: params.offset.y } : { x: 0, y: 0 };
    const liftedMask = params.liftedMask ? new Uint8Array(params.liftedMask) : undefined;

    const move = new FloatingMove({
      targetLayerId: params.targetLayerId,
      canvasSize,
      liftedMask: liftedMask ?? null,
      liftBounds: {
        x: origin.x,
        y: origin.y,
        width: params.width,
        height: params.height,
      },
      floatingPixels: params.buffer,
      floatingSize: {
        width: params.width,
        height: params.height,
      },
      origin,
      offset,
    });

    this.liftedMask = liftedMask;
    this.floatingMove = move;
    this.movingSignal[1](true);
    setActiveFloatingMove(move);

    this.perfOp?.end('cancelled');
    this.perfMoveCount = 0;
    this.perfOp = perfCollector.beginOp({
      kind: 'selection.floatingMove',
      category: 'selection',
      mode: 'continuous',
      params: {
        floatingW: params.width,
        floatingH: params.height,
      },
    });
    this.debugLog('startMove', { width: params.width, height: params.height, origin, offset });
    this.requestFrame();
  }

  public moveTo(newOffset: Vec2): void {
    this.debugLog('moveTo', { offset: newOffset });
    if (!this.floatingMove) {
      logSystemError('attempt to move, but nothing is moving.', { label: this.LOG_LABEL });
      return;
    }

    this.floatingMove.setOffset({ x: newOffset.x, y: newOffset.y });
    if (this.perfOp) this.perfMoveCount++;
    this.requestFrame();
  }

  public commit(): void {
    this.debugLog('commit', {});
    const move = this.floatingMove;
    if (!move) {
      logSystemError('attempt to commit, but nothing is moving.', { label: this.LOG_LABEL });
      this.reset();
      return;
    }

    try {
      const targetLayer = project.layers.get(move.targetLayerId);
      if (!targetLayer) {
        logSystemError('attempt to commit, but the target layer is missing. the move is dropped.', { label: this.LOG_LABEL });
        this.restoreSelectionOnDrop();
        return;
      }

      let nextSelectionMask: Uint8Array | null = null;
      if (this.liftedMask) {
        const { width, height } = project.canvas.size;
        if (this.liftedMask.length === width * height) {
          const offset = move.getOffset();
          nextSelectionMask = applyMaskOffset(this.liftedMask, width, height, offset.x, offset.y);
        }
      }

      const tPatch0 = this.perfOp ? performance.now() : 0;
      const patch = move.createPatch(project.tiles, targetLayer.surface);
      if (this.perfOp) {
        this.perfOp.addPhase('commitPatch', performance.now() - tPatch0);
        this.perfOp.setParam('touchedTiles', patch.tiles.size);
      }
      setActiveFloatingMove(null);
      const tApply0 = this.perfOp ? performance.now() : 0;
      const committed = project.layers.applyPatch(patch, {
        selectionMask: nextSelectionMask,
        label: 'move',
        actionKind: 'move',
      });
      if (!committed && nextSelectionMask) {
        project.selection.set(nextSelectionMask, { register: false });
      }
      if (this.perfOp) {
        this.perfOp.addPhase('commitApply', performance.now() - tApply0);
        this.perfOp.setParam('moveEvents', this.perfMoveCount);
        this.perfOp.end('completed');
        this.perfOp = null;
      }
    } finally {
      this.reset();
    }
  }

  public cancel(): void {
    try {
      if (this.perfOp) {
        this.perfOp.setParam('moveEvents', this.perfMoveCount);
        this.perfOp.end('cancelled');
        this.perfOp = null;
      }
      setActiveFloatingMove(null);
      this.restoreSelectionOnDrop();
    } finally {
      this.reset();
    }
  }

  private restoreSelectionOnDrop(): void {
    if (!this.floatingMove) return;
    if (this.liftedMask) {
      selectionManager.setBack(new Uint8Array(this.liftedMask));
      selectionManager.clearFront();
    } else {
      selectionManager.clearAll();
    }
  }

  private reset(): void {
    if (this.perfOp) {
      this.perfOp.end('cancelled');
      this.perfOp = null;
    }
    this.perfMoveCount = 0;
    setActiveFloatingMove(null);
    this.floatingMove = undefined;
    this.liftedMask = undefined;
    this.movingSignal[1](false);
    this.requestFrame();
  }

  subscribe(listener: FloatingMoveListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private debugLog(message: string, ...details: unknown[]) {
    if (VERBOSE_LOG_ENABLED)
      logSystemInfo(message, {
        label: this.LOG_LABEL,
        details: details.length ? details : undefined,
        debugOnly: true,
      });
  }

  private emitChange() {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const floatingMoveManager = new FloatingMoveManager();

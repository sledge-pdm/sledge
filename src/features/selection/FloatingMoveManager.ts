import { applyMaskOffset, FloatingMove, type Vec2 } from '@sledge-pdm/engine';
import { VERBOSE_LOG_ENABLED } from '~/Consts';
import { project, setActiveFloatingMove } from '~/engine';
import { logSystemError, logSystemInfo } from '~/features/log/service';
import { perfCollector, type PerfOpHandle } from '~/features/perf';
import { selectionManager } from '~/features/selection/SelectionManager';
import SelectionMask from '~/features/selection/SelectionMask';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { requestCanvasRender } from '~/webgl/service';

export type MoveMode = 'selection' | 'pasted';
type FloatingMoveListener = () => void;

export interface FloatingBuffer {
  buffer: Uint8ClampedArray;
  width: number;
  height: number;
  offset: Vec2;
  origin?: Vec2;
}

class FloatingMoveManager {
  private readonly LOG_LABEL = 'FloatingMoveManager';

  private targetLayerId: string | undefined = undefined;
  private floatingBuffer: FloatingBuffer | undefined = undefined;
  private floatingArea: SelectionMask | undefined = undefined;
  private floatingMove: FloatingMove | undefined = undefined;
  private state: MoveMode | undefined = undefined;
  private listeners = new Set<FloatingMoveListener>();
  private perfOp: PerfOpHandle | null = null;
  private perfMoveCount = 0;

  public getTargetLayerId(): string | undefined {
    return this.targetLayerId;
  }

  public getFloatingBuffer() {
    return this.floatingBuffer;
  }

  public getFloatingArea() {
    return this.floatingArea;
  }

  public getOffset() {
    return this.floatingBuffer?.offset;
  }

  public isMoving() {
    return this.floatingBuffer !== undefined;
  }

  public getState() {
    return this.state;
  }

  private requestFrame() {
    requestCanvasRender('floating-move');
    this.emitChange();
  }

  public async startMove(floatingBuffer: FloatingBuffer, state: MoveMode, targetLayerId: string, selectionMask?: SelectionMask) {
    const canvasSize = projectStore.canvas.size;
    if (!canvasSize.width || !canvasSize.height) return;
    if (!project.layers.get(targetLayerId)) return;

    this.floatingArea = selectionMask ? cloneMask(selectionMask) : undefined;
    this.targetLayerId = targetLayerId;
    this.floatingBuffer = {
      ...floatingBuffer,
      offset: { x: floatingBuffer.offset.x, y: floatingBuffer.offset.y },
      origin: floatingBuffer.origin ? { x: floatingBuffer.origin.x, y: floatingBuffer.origin.y } : { x: 0, y: 0 },
    };
    this.state = state;

    const liftedMask = state === 'selection' ? (this.floatingArea?.getMask() ?? null) : null;
    const origin = this.floatingBuffer.origin ?? { x: 0, y: 0 };

    const move = new FloatingMove({
      targetLayerId,
      canvasSize,
      liftedMask,
      liftBounds: {
        x: origin.x,
        y: origin.y,
        width: this.floatingBuffer.width,
        height: this.floatingBuffer.height,
      },
      floatingPixels: this.floatingBuffer.buffer,
      floatingSize: {
        width: this.floatingBuffer.width,
        height: this.floatingBuffer.height,
      },
      origin,
      offset: this.floatingBuffer.offset,
    });

    this.floatingMove = move;
    setActiveFloatingMove(move);
    this.perfOp?.end('cancelled');
    this.perfMoveCount = 0;
    this.perfOp = perfCollector.beginOp({
      kind: 'selection.floatingMove',
      category: 'selection',
      mode: 'continuous',
      params: {
        state,
        floatingW: this.floatingBuffer.width,
        floatingH: this.floatingBuffer.height,
      },
    });
    this.debugLog('startMove', { floatingBuffer, state });
    this.requestFrame();
  }

  public async moveDelta(delta: Vec2) {
    this.debugLog('moveDelta', { delta });
    if (!this.floatingBuffer || !this.floatingMove) {
      logSystemError('attempt to move, but nothing is moving.', { label: this.LOG_LABEL });
      return;
    }

    const nextOffset = this.floatingMove.moveDelta(delta);
    this.floatingBuffer.offset = nextOffset;
    if (this.perfOp) this.perfMoveCount++;
    this.requestFrame();
    return this.floatingBuffer;
  }

  public async moveTo(newOffset: Vec2) {
    this.debugLog('moveTo', { offset: newOffset });
    if (!this.floatingBuffer || !this.floatingMove) {
      logSystemError('attempt to move, but nothing is moving.', { label: this.LOG_LABEL });
      return;
    }

    this.floatingBuffer.offset = { x: newOffset.x, y: newOffset.y };
    this.floatingMove.setOffset(this.floatingBuffer.offset);
    if (this.perfOp) this.perfMoveCount++;
    this.requestFrame();
    return this.floatingBuffer;
  }

  public commit() {
    this.debugLog('commit', {});
    if (!this.floatingBuffer || !this.targetLayerId || !this.floatingMove) {
      logSystemError('attempt to commit, but nothing is moving.', { label: this.LOG_LABEL });
      this.reset();
      return;
    }

    try {
      const targetLayer = project.layers.get(this.targetLayerId);
      if (!targetLayer) {
        logSystemError('attempt to commit, but the target layer is missing. the move is dropped.', { label: this.LOG_LABEL });
        this.restoreSelectionOnDrop();
        return;
      }

      let nextSelectionMask: Uint8Array | null = null;
      if (this.state === 'selection' && this.floatingArea) {
        const width = this.floatingArea.getWidth();
        const height = this.floatingArea.getHeight();
        const canvasSize = project.canvas.size;
        if (width === canvasSize.width && height === canvasSize.height) {
          const offset = this.floatingBuffer.offset;
          nextSelectionMask = new Uint8Array(applyMaskOffset(this.floatingArea.getMask(), width, height, offset.x, offset.y));
        }
      }

      const tPatch0 = this.perfOp ? performance.now() : 0;
      const patch = this.floatingMove.createPatch(project.tiles, targetLayer.surface);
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

  public cancel() {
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

  private restoreSelectionOnDrop() {
    if (this.state !== 'selection') return;
    if (this.floatingArea) {
      selectionManager.setBack(cloneMask(this.floatingArea));
      selectionManager.clearFront();
    } else {
      selectionManager.clearAll();
    }
  }

  private reset() {
    if (this.perfOp) {
      this.perfOp.end('cancelled');
      this.perfOp = null;
    }
    this.perfMoveCount = 0;
    setActiveFloatingMove(null);
    this.floatingMove = undefined;
    this.state = undefined;
    this.floatingBuffer = undefined;
    this.targetLayerId = undefined;
    this.floatingArea = undefined;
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

const cloneMask = (mask: SelectionMask): SelectionMask => {
  const cloned = new SelectionMask(mask.getWidth(), mask.getHeight());
  cloned.setMask(new Uint8Array(mask.getMask()));
  return cloned;
};

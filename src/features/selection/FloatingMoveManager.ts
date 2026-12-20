import { Vec2 } from '@sledge-pdm/core';
import { VERBOSE_LOG_ENABLED } from '~/Consts';
import { projectSession } from '~/engine';
import { beginEditSession } from '~/features/edit_session';
import { logSystemError, logSystemInfo } from '~/features/log/service';
import { selectionManager } from '~/features/selection/SelectionManager';
import SelectionMask from '~/features/selection/SelectionMask';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { apply_mask_offset } from '~/utils/wasm';
import { updateFrascoCanvas } from '~/webgl/service';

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
  private state: MoveMode | undefined = undefined;
  private listeners = new Set<FloatingMoveListener>();
  private endSession: (() => void) | undefined = undefined;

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
    updateFrascoCanvas('floating-move');
    this.emitChange();
  }

  public async startMove(floatingBuffer: FloatingBuffer, state: MoveMode, targetLayerId: string, selectionMask?: SelectionMask) {
    const canvasSize = projectStore.canvas.size;
    if (!canvasSize.width || !canvasSize.height) return;
    if (!projectSession.getLayer(targetLayerId)) return;

    this.floatingArea = selectionMask ? cloneMask(selectionMask) : undefined;
    this.targetLayerId = targetLayerId;
    this.floatingBuffer = {
      ...floatingBuffer,
      offset: { x: floatingBuffer.offset.x, y: floatingBuffer.offset.y },
      origin: floatingBuffer.origin ? { x: floatingBuffer.origin.x, y: floatingBuffer.origin.y } : { x: 0, y: 0 },
    };
    this.state = state;

    const liftedMask01 = state === 'selection' ? (this.floatingArea?.getMask() ?? null) : null;
    const origin = this.floatingBuffer.origin ?? { x: 0, y: 0 };

    const started = projectSession.beginFloatingMove({
      targetLayerId,
      liftedMask01,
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

    if (!started) {
      this.reset();
      return;
    }

    this.debugLog('startMove', { floatingBuffer, state });

    this.endSession?.();
    this.endSession = beginEditSession({
      label: 'move',
      isExclusive: () => this.isMoving(),
      interrupt: () => this.cancel(),
      finalize: () => this.commit(),
    });

    this.requestFrame();
  }

  public async moveDelta(delta: Vec2) {
    this.debugLog('moveDelta', { delta });
    if (!this.floatingBuffer) {
      logSystemError('attempt to move, but nothing is moving.', { label: this.LOG_LABEL });
      return;
    }

    const nextOffset = {
      x: this.floatingBuffer.offset.x + delta.x,
      y: this.floatingBuffer.offset.y + delta.y,
    };
    this.floatingBuffer.offset = nextOffset;
    projectSession.updateFloatingMoveOffset(nextOffset);
    this.requestFrame();
    return this.floatingBuffer;
  }

  public async moveTo(newOffset: Vec2) {
    this.debugLog('moveTo', { offset: newOffset });
    if (!this.floatingBuffer) {
      logSystemError('attempt to move, but nothing is moving.', { label: this.LOG_LABEL });
      return;
    }

    this.floatingBuffer.offset = { x: newOffset.x, y: newOffset.y };
    projectSession.updateFloatingMoveOffset(this.floatingBuffer.offset);
    this.requestFrame();
    return this.floatingBuffer;
  }

  public commit() {
    this.debugLog('commit', {});
    if (!this.floatingBuffer || !this.targetLayerId) {
      logSystemError('attempt to commit, but nothing is moving.', { label: this.LOG_LABEL });
      this.reset();
      return;
    }

    try {
      if (!projectSession.getLayer(this.targetLayerId)) {
        logSystemError('attempt to commit, but the target layer is missing. the move is dropped.', { label: this.LOG_LABEL });
        projectSession.cancelStage();
        this.restoreSelectionOnDrop();
        return;
      }

      let nextSelectionMask01: Uint8Array | null = null;
      if (this.state === 'selection' && this.floatingArea) {
        const width = this.floatingArea.getWidth();
        const height = this.floatingArea.getHeight();
        const canvasSize = projectSession.getState().canvasSize;
        if (width === canvasSize.width && height === canvasSize.height) {
          const offset = this.floatingBuffer.offset;
          nextSelectionMask01 = new Uint8Array(apply_mask_offset(this.floatingArea.getMask(), width, height, offset.x, offset.y));
        }
      }

      // Single atomic commit updates both the layer surface and shifted selection mask together!
      const committed = projectSession.commitFloatingMove(nextSelectionMask01);
      if (!committed) {
        this.restoreSelectionOnDrop();
      }
    } finally {
      this.reset();
    }
  }

  public cancel() {
    try {
      projectSession.cancelStage();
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
    this.state = undefined;
    this.floatingBuffer = undefined;
    this.targetLayerId = undefined;
    this.floatingArea = undefined;

    this.endSession?.();
    this.endSession = undefined;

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

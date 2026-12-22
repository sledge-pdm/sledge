import { VERBOSE_LOG_ENABLED } from '~/Consts';
import { isBusy } from '~/features/busy';
import { clipZoom, rotateInCenter, setOffset, zoomTowardWindowPos } from '~/features/canvas';
import { clearCoordinateCache } from '~/features/canvas/transform/CanvasPositionCalculator';
import { tryRedo, tryUndo } from '~/features/history';
import { logSystemInfo, logSystemWarn } from '~/features/log';
import { perfCollector, round2, type PerfOpHandle } from '~/features/perf';
import { selectionManager } from '~/features/selection/SelectionManager';
import { interactStore, setInteractStore, toolStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';
import { WindowPos } from '~/types/CoordinateTypes';
import { isMacOS } from '~/utils/OSUtils';
import TouchRotationSnapper from './TouchRotationSnapper';

const LOG_LABEL = 'CanvasAreaInteract';
const logDebug = (message: string, ...details: unknown[]) => {
  if (VERBOSE_LOG_ENABLED)
    logSystemInfo(message, {
      label: LOG_LABEL,
      details: details.length ? details : undefined,
      debugOnly: true,
    });
};
const logDebugWarn = (message: string, ...details: unknown[]) => {
  if (VERBOSE_LOG_ENABLED)
    logSystemWarn(message, {
      label: LOG_LABEL,
      details: details.length ? details : undefined,
      debugOnly: true,
    });
};

/**
 * 最適化されたCanvasAreaInteract
 * - getBoundingClientRect呼び出しを最小化
 * - 統一座標変換システムを使用
 * - 不要な計算を削減
 */
type TrackedPointer = {
  x: number;
  y: number;
  type: PointerEvent['pointerType'];
};

class CanvasAreaInteract {
  private pointers = new Map<number, TrackedPointer>();

  private lastPointX: number = 0;
  private lastPointY: number = 0;

  private lastDist: number = 0;
  private lastAngle: number = 0;

  private lastAppliedDist = 0; // distance at last applied frame
  private lastAppliedAngle = 0; // angle (radian) at last applied frame
  private lastAppliedMidX = 0; // midpoint (screen) at last applied frame
  private lastAppliedMidY = 0;

  // タッチ回転用スナッパ（2本指ジェスチャ中のみ動作）
  private rotationSnapper = new TouchRotationSnapper();
  private perfViewportOp: PerfOpHandle | null = null;
  private perfViewportEventCount = 0;
  private perfWheelOp: PerfOpHandle | null = null;
  private perfWheelEventCount = 0;
  private perfWheelTimer: number | undefined;

  private startViewportPerfOp(kind: 'viewport.pan' | 'viewport.pinch', inputType: string) {
    this.endViewportPerfOp('completed');
    this.perfViewportEventCount = 0;
    this.perfViewportOp = perfCollector.beginOp({
      kind,
      category: 'viewport',
      mode: 'continuous',
      params: {
        inputType,
        fromZoom: round2(interactStore.zoom),
      },
    });
  }

  private endViewportPerfOp(status: 'completed' | 'cancelled' = 'completed') {
    if (!this.perfViewportOp) return;
    this.perfViewportOp.setParams({
      eventCount: this.perfViewportEventCount,
      toZoom: round2(interactStore.zoom),
    });
    this.perfViewportOp.end(status);
    this.perfViewportOp = null;
    this.perfViewportEventCount = 0;
  }

  private touchWheelPerfOp(kind: 'viewport.zoom' | 'viewport.rotate', inputType: string) {
    if (!perfCollector.isCollecting()) return;
    if (!this.perfWheelOp) {
      this.perfWheelEventCount = 0;
      this.perfWheelOp = perfCollector.beginOp({
        kind,
        category: 'viewport',
        mode: 'continuous',
        params: {
          inputType,
          fromZoom: round2(interactStore.zoom),
        },
      });
    }
    this.perfWheelEventCount++;
    if (this.perfWheelTimer !== undefined) {
      window.clearTimeout(this.perfWheelTimer);
    }
    this.perfWheelTimer = window.setTimeout(() => {
      this.perfWheelTimer = undefined;
      if (!this.perfWheelOp) return;
      this.perfWheelOp.setParams({
        eventCount: this.perfWheelEventCount,
        toZoom: round2(interactStore.zoom),
      });
      this.perfWheelOp.end('completed');
      this.perfWheelOp = null;
      this.perfWheelEventCount = 0;
    }, 200);
  }

  private releasePointerCaptureSafely(pointerId: number) {
    if (this.wrapperRef.hasPointerCapture(pointerId)) {
      try {
        this.wrapperRef.releasePointerCapture(pointerId);
      } catch {}
    }
  }

  private resetGestureMetrics() {
    this.lastDist = 0;
    this.lastAngle = 0;
    this.lastAppliedDist = 0;
    this.lastAppliedAngle = 0;
    this.lastAppliedMidX = 0;
    this.lastAppliedMidY = 0;
  }

  private clearAllPointers(reason: string) {
    if (this.pointers.size === 0) return;
    logDebugWarn(`clearAllPointers: ${reason}`, Array.from(this.pointers.keys()));
    for (const pointerId of this.pointers.keys()) {
      this.releasePointerCaptureSafely(pointerId);
    }
    this.pointers.clear();
    setInteractStore('isDragging', false);
    this.rotationSnapper.onGestureEnd();
    this.resetGestureMetrics();
    this.endViewportPerfOp('cancelled');
  }

  private getTouchPointers(): TrackedPointer[] {
    return Array.from(this.pointers.values()).filter((pointer) => pointer.type === 'touch');
  }

  public updateCursor = (cursor: 'auto' | 'default' | 'move') => {
    this.canvasStack.style.cursor = cursor;
    this.wrapperRef.style.cursor = cursor;
  };

  constructor(
    private canvasStack: HTMLDivElement,
    private wrapperRef: HTMLDivElement
  ) {
    // UAジェスチャ（パン/ズーム/長押し右クリック等）を無効化
    this.wrapperRef.style.touchAction = 'none';
    (this.wrapperRef.style as any).msTouchAction = 'none';
    this.canvasStack.style.touchAction = 'none';
    (this.canvasStack.style as any).msTouchAction = 'none';
  }

  static isDragKey(e: PointerEvent): boolean {
    return isMacOS() ? e.metaKey : e.ctrlKey;
  }

  static isDraggable(e: PointerEvent) {
    if (e.buttons === 4) {
      return true;
    }

    if (e.buttons === 1 && CanvasAreaInteract.isDragKey(e)) {
      if (selectionManager.hasSelection()) return false;
      // angle-snapped line
      if (toolStore.activeToolCategory === 'pen' || toolStore.activeToolCategory === 'eraser') {
        if (e.shiftKey) return false;
      }

      return true;
    }
    return false;
  }

  private handleMouseDown(e: MouseEvent) {
    // the side buttons are undo/redo, which rewrite the very layers a running operation is reading.
    if (isBusy()) return;
    if (e.button === 3) {
      e.preventDefault();
      tryUndo();
    } else if (e.button === 4) {
      e.preventDefault();
      tryRedo();
    }
  }

  private handlePointerDown(e: PointerEvent) {
    // no new gesture starts while an operation holds the window. move and up are left alone below, so a
    // gesture that was already under way still gets to end and release its pointers.
    if (isBusy()) return;
    const start = new Date().getTime();
    logDebug(`handlePointerDown start`);
    this.lastPointX = e.clientX;
    this.lastPointY = e.clientY;

    if (this.perfViewportOp) {
      this.perfViewportEventCount++;
      perfCollector.recordPointerInput(e.timeStamp);
    }

    if (e.pointerType === 'touch') {
      if (this.pointers.size > 0 && this.getTouchPointers().length === 0) {
        this.clearAllPointers('touch-start');
      }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
      // タッチ
      const touchPointers = this.getTouchPointers();
      if (touchPointers.length === 1) {
        this.wrapperRef.setPointerCapture(e.pointerId);
        setInteractStore('isDragging', true);
        this.startViewportPerfOp('viewport.pan', 'touch');
      } else if (touchPointers.length === 2) {
        this.startViewportPerfOp('viewport.pinch', 'touch');
        for (const [id, pointer] of this.pointers) {
          if (pointer.type === 'touch') {
            this.wrapperRef.setPointerCapture(id);
          }
        }
        this.wrapperRef.setPointerCapture(e.pointerId);
        // ピンチズームの開始時に距離を記録
        const [p0, p1] = touchPointers;
        this.lastDist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        this.lastAngle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
        // 回転スナップ状態初期化
        this.rotationSnapper.onGestureStart(interactStore.rotation);

        // Initialize applied state for RAF-based updates
        this.lastAppliedDist = this.lastDist;
        this.lastAppliedAngle = this.lastAngle;
        this.lastAppliedMidX = (p0.x + p1.x) / 2;
        this.lastAppliedMidY = (p0.y + p1.y) / 2;
      }
    } else {
      // タッチ以外
      if (e.pointerType === 'mouse') {
        if (e.button === 3) {
          e.preventDefault();
          e.stopImmediatePropagation();
          tryUndo();
          return;
        } else if (e.button === 4) {
          e.preventDefault();
          e.stopImmediatePropagation();
          tryRedo();
          return;
        }
      }

      if (CanvasAreaInteract.isDraggable(e)) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
        this.wrapperRef.setPointerCapture(e.pointerId);
        setInteractStore('isDragging', true);
        this.startViewportPerfOp('viewport.pan', e.pointerType);
      }
    }
    const end = new Date().getTime();
    logDebug(`handlePointerDown executed in ${end - start} ms`);
  }

  private handlePointerMove(e: PointerEvent) {
    const start = new Date().getTime();
    logDebug(`handlePointerMove start`);
    this.lastPointX = e.clientX;
    this.lastPointY = e.clientY;

    this.updateCursor('auto');
    if (!this.pointers.has(e.pointerId)) {
      logDebugWarn(`handlePointerMove cancelled because don't have current pointer`);
      return;
    }
    if (e.buttons === 0 && e.pointerType !== 'touch') {
      logDebugWarn(`handlePointerMove detected buttons=0. treat as pointerup`, e.pointerId);
      this.handlePointerUp(e);
      return;
    }
    const prev = this.pointers.get(e.pointerId)!;
    const now = { x: e.clientX, y: e.clientY };
    this.pointers.set(e.pointerId, { x: now.x, y: now.y, type: prev.type });

    if (this.perfViewportOp) {
      this.perfViewportEventCount++;
      perfCollector.recordPointerInput(e.timeStamp);
    }

    if (e.pointerType === 'touch') {
      // タッチ
      const touchPointers = this.getTouchPointers();
      if (touchPointers.length === 1 && interactStore.isDragging) {
        // 一本指のパン
        const dx = now.x - prev.x,
          dy = now.y - prev.y;
        setOffset({
          x: interactStore.offset.x + dx,
          y: interactStore.offset.y + dy,
        });
        // キャッシュをクリア（状態変更のため）
        clearCoordinateCache();
      } else if (touchPointers.length === 2) {
        // 2本指: 統一座標系を使用した最適化
        const [p0, p1] = touchPointers;

        // 現在値計算
        const distNew = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        if (this.lastAppliedDist === 0) this.lastAppliedDist = distNew; // 初期防御
        const scaleFact = distNew / this.lastAppliedDist;
        const zoomOld = interactStore.zoom;
        const newZoomRaw = zoomOld * scaleFact;

        // 中点
        const midX = (p0.x + p1.x) / 2;
        const midY = (p0.y + p1.y) / 2;
        const prevMidX = this.lastAppliedMidX;
        const prevMidY = this.lastAppliedMidY;

        // 角度
        const angleNew = Math.atan2(p1.y - p0.y, p1.x - p0.x);
        const deltaRad = angleNew - this.lastAppliedAngle;
        const rotOldDeg = interactStore.rotation;
        const rotCandidateRaw = rotOldDeg + (deltaRad * 180) / Math.PI;
        const rotProcessed = this.rotationSnapper.process(rotCandidateRaw);

        // 1. ズーム処理（中心維持を含む）
        const midWindowPos = WindowPos.from({ x: midX, y: midY });
        zoomTowardWindowPos(midWindowPos, newZoomRaw);

        // 2. 併進処理（純粋な移動のみ）
        const deltaWindowX = midX - prevMidX;
        const deltaWindowY = midY - prevMidY;

        // 3. 回転処理（現在の中点を基準に）
        rotateInCenter(midWindowPos, rotProcessed);

        setOffset({
          x: interactStore.offset.x + deltaWindowX,
          y: interactStore.offset.y + deltaWindowY,
        });

        this.lastAppliedDist = distNew;
        this.lastAppliedAngle = angleNew;
        this.lastAppliedMidX = midX;
        this.lastAppliedMidY = midY;

        // 大きな変更時はキャッシュクリア
        clearCoordinateCache();
      }
    } else {
      // タッチ以外
      if (CanvasAreaInteract.isDraggable(e)) {
        this.pointers.set(e.pointerId, { x: now.x, y: now.y, type: prev.type });
        if (interactStore.isDragging) {
          const dx = e.clientX - prev.x;
          const dy = e.clientY - prev.y;
          setOffset({
            x: interactStore.offset.x + dx,
            y: interactStore.offset.y + dy,
          });
          clearCoordinateCache();
          this.updateCursor('move');
        } else {
          this.updateCursor('auto');
        }
      } else {
        this.updateCursor('auto');
      }
    }
    const end = new Date().getTime();
    logDebug(`handlePointerMove executed in ${end - start} ms`);
  }

  private handlePointerUp(e: PointerEvent) {
    this.lastPointX = e.clientX;
    this.lastPointY = e.clientY;

    this.pointers.delete(e.pointerId);
    this.releasePointerCaptureSafely(e.pointerId);
    const touchPointers = this.getTouchPointers();
    if (touchPointers.length < 2) {
      // 2本指ピンチ終了時にスナップ状態リセット
      this.rotationSnapper.onGestureEnd();
    }
    if (this.pointers.size === 0) {
      setInteractStore('isDragging', false);
      this.resetGestureMetrics();
      this.endViewportPerfOp('completed');
    }
  }

  private handlePointerCancel(e: PointerEvent) {
    this.handlePointerUp(e);
  }

  private handleLostPointerCapture(e: PointerEvent) {
    if (!this.pointers.has(e.pointerId)) return;
    logDebugWarn(`lostpointercapture detected. cleanup pointer`, e.pointerId);
    this.handlePointerUp(e);
  }

  private handleWheel(e: WheelEvent) {
    if (isBusy()) return;
    if (e.shiftKey) {
      this.touchWheelPerfOp('viewport.rotate', 'wheel');
      const amount = globalConfig.editor.rotateDegreePerWheelScroll;
      const mousePos: WindowPos = WindowPos.from({
        x: this.lastPointX,
        y: this.lastPointY,
      });
      if (e.deltaY > 0) {
        rotateInCenter(mousePos, interactStore.rotation + amount);
      } else {
        rotateInCenter(mousePos, interactStore.rotation - amount);
      }
      clearCoordinateCache();
      return;
    }

    this.touchWheelPerfOp('viewport.zoom', 'wheel');
    this.zoom(e.deltaY, 1);
  }

  private zoom(deltaY: number, multiply: number): boolean {
    const delta = (deltaY > 0 ? -interactStore.wheelZoomStep : interactStore.wheelZoomStep) * multiply;

    const zoomOld = interactStore.zoom;
    let zoomNew = interactStore.zoom + interactStore.zoom * delta;
    zoomNew = clipZoom(zoomNew);

    // 統一座標系を使用：zoomTowardWindowPosで一括処理
    const mouseWindowPos = WindowPos.from({ x: this.lastPointX, y: this.lastPointY });
    const zoomed = zoomTowardWindowPos(mouseWindowPos, zoomNew);

    if (zoomed) {
      clearCoordinateCache();
    }

    return zoomed;
  }

  private KEY_ZOOM_MULT = 1.3;

  private handleKeyDown(e: KeyboardEvent) {
    // on `window`, so it is still heard while the modal has focus.
    if (isBusy()) return;
    if (e.ctrlKey) {
      if (e.key === '+') {
        // in
        this.zoom(-1, this.KEY_ZOOM_MULT);
      } else if (e.key === '-') {
        // out
        this.zoom(1, this.KEY_ZOOM_MULT);
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent) {
    // キーアップ処理は現状不要
  }

  private onMouseDown = this.handleMouseDown.bind(this);
  private onPointerDown = this.handlePointerDown.bind(this);
  private onPointerMove = this.handlePointerMove.bind(this);
  private onPointerUp = this.handlePointerUp.bind(this);
  private onPointerCancel = this.handlePointerCancel.bind(this);
  private onLostPointerCapture = this.handleLostPointerCapture.bind(this);
  private onWheel = this.handleWheel.bind(this);
  private onKeyDown = this.handleKeyDown.bind(this);
  private onKeyUp = this.handleKeyUp.bind(this);

  public setInteractListeners() {
    this.removeInteractListeners();
    this.wrapperRef.addEventListener('mousedown', this.onMouseDown);
    this.wrapperRef.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    this.wrapperRef.addEventListener('pointercancel', this.onPointerCancel);
    this.wrapperRef.addEventListener('lostpointercapture', this.onLostPointerCapture);
    this.wrapperRef.addEventListener('wheel', this.onWheel);
    // keyboard
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    logDebug('setInteractListeners done');
  }

  public removeInteractListeners() {
    this.endViewportPerfOp('cancelled');
    if (this.perfWheelTimer !== undefined) {
      window.clearTimeout(this.perfWheelTimer);
      this.perfWheelTimer = undefined;
    }
    this.perfWheelOp?.end('cancelled');
    this.perfWheelOp = null;
    this.wrapperRef.removeEventListener('mousedown', this.onMouseDown);
    this.wrapperRef.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    this.wrapperRef.removeEventListener('pointercancel', this.onPointerCancel);
    this.wrapperRef.removeEventListener('lostpointercapture', this.onLostPointerCapture);
    this.wrapperRef.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }
}

export default CanvasAreaInteract;

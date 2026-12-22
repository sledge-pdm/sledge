import { css } from '@acab/ecsstatic';
import { Vec2 } from '@sledge-pdm/engine';
import { batch, Component, createSignal, onCleanup, onMount } from 'solid-js';
import CanvasAreaInteract from '~/components/canvas/CanvasAreaInteract';
import { VERBOSE_LOG_ENABLED } from '~/Consts';
import { canvasSize, project, setActiveStrokeFinalizer } from '~/engine';
import { isBusy } from '~/features/busy';
import CanvasToolOperator, { DrawState } from '~/features/canvas/CanvasToolOperator';
import { coordinateTransform } from '~/features/canvas/transform/UnifiedCoordinateTransform';
import { clipboardCopy, clipboardCut } from '~/features/io/clipboard/ClipboardActions';
import { activeLayer } from '~/features/layer';
import { logSystemInfo, logSystemWarn, logUserError } from '~/features/log/service';
import { perfCollector } from '~/features/perf';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { convertSelectionToImage, deleteSelectedArea, invertSelectionArea, isPositionWithinSelection } from '~/features/selection/service';
import { getActiveToolCategory } from '~/features/tools/ToolController';
import { TOOL_CATEGORIES } from '~/features/tools/ToolTypes';
import { interactStore, setInteractStore, toolStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';
import { showContextMenu } from '~/utils/contextMenu';
import { ContextMenuItems } from '~/utils/ContextMenuItems';
import { window as platformWindow, UnlistenFn } from '~/utils/platform';

const strokeArea = css`
  position: absolute;
  touch-action: none;
  pointer-events: all;
  z-index: var(--zindex-interact-area);
`;

function getWindowMousePosition(e: MouseEvent | PointerEvent | TouchEvent): Vec2 {
  if ('clientX' in e && 'clientY' in e) {
    return { x: e.clientX, y: e.clientY };
  }
  if ('touches' in e && e.touches.length > 0) {
    return { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }
  return { x: 0, y: 0 };
}

function getCanvasMousePosition(e: MouseEvent | PointerEvent | TouchEvent): Vec2 {
  return coordinateTransform.windowToCanvasVec2(getWindowMousePosition(e));
}

// レイヤーごとのキャンバスの上でタッチイベントを受ける領域
export const StrokeCanvas: Component = () => {
  const LOG_LABEL = 'StrokeCanvas';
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

  const operator = new CanvasToolOperator(() => activeLayer().id);

  const [isInStroke, setIsInStroke] = createSignal<boolean>(false);
  const handledPointerDown = new WeakSet<PointerEvent>();
  let lastStrokeCanvasPosition: Vec2 | undefined = undefined;

  function openGesture() {
    setIsInStroke(true);
    setActiveStrokeFinalizer(finalizeStroke);
  }

  function closeGesture() {
    setIsInStroke(false);
    lastStrokeCanvasPosition = undefined;
    setActiveStrokeFinalizer(null);
  }

  function isDrawableClick(e: PointerEvent): boolean {
    // an operation holding the window is reading these layers. it also finalized any stroke that was open
    // when it started, so there is nothing here to continue either.
    if (isBusy()) {
      return false;
    }
    if (interactStore.isCanvasSizeFrameMode) {
      return false;
    }
    if (toolStore.activeToolCategory !== TOOL_CATEGORIES.MOVE && floatingMoveManager.isMoving()) {
      return false;
    }
    if (e.pointerType === 'touch') return false;

    // 基本的にはCanvasAreaInteractのisDraggableと逆の関係
    if (CanvasAreaInteract.isDraggable(e)) {
      // キャンバスドラッグが有効な場合は描画不可
      return false;
    }

    // マウスおよびペンにおいては右、左クリック相当のクリックだけを描画可能なクリックとする（中クリックは弾く）
    // 右クリックはツールのallowRightClickによってほぼ弾かれる
    if ((e.pointerType === 'mouse' || e.pointerType === 'pen') && e.buttons !== 1 && e.buttons !== 2) {
      return false;
    }

    return true;
  }

  function updatePointerState(e: PointerEvent) {
    const windowPosition = getWindowMousePosition(e);
    const canvasPosition = coordinateTransform.windowToCanvasVec2(windowPosition);
    const onCanvas = isOnCanvas(canvasPosition);
    const onStrokeDetectArea = isPointerOnStrokeDetectArea(e.target);

    batch(() => {
      setInteractStore('lastPointerWindow', windowPosition);
      setInteractStore('lastPointerOnCanvas', canvasPosition);
      setInteractStore('isPointerOnCanvas', onCanvas);
      setInteractStore('isPointerOnStrokeDetectArea', onStrokeDetectArea);
    });

    return { canvasPosition, onCanvas };
  }

  function handlePointerDown(e: PointerEvent) {
    if (handledPointerDown.has(e)) return;
    handledPointerDown.add(e);
    const start = VERBOSE_LOG_ENABLED ? performance.now() : 0;
    logDebug(`handlePointerDown start`);
    if (!isDrawableClick(e)) {
      if (interactStore.isCanvasSizeFrameMode) {
        logUserError('quit frame resize mode before draw!', { label: LOG_LABEL });
      }
      if (toolStore.activeToolCategory !== TOOL_CATEGORIES.MOVE && floatingMoveManager.isMoving()) {
        logUserError('commit or cancel move mode before draw!', { label: LOG_LABEL });
      }
      logDebugWarn(`handlePointerDown cancelled because not drawable click`);
      return;
    }

    const { canvasPosition } = updatePointerState(e);
    lastStrokeCanvasPosition = canvasPosition;
    if (perfCollector.isCollecting()) {
      perfCollector.recordPointerInput(e.timeStamp);
    }
    const started = operator.handleDraw(DrawState.start, e, getActiveToolCategory(), canvasPosition);
    if (started) openGesture();
    else closeGesture();
    if (VERBOSE_LOG_ENABLED) {
      logDebug(`handlePointerDown executed in ${performance.now() - start} ms`);
    }
  }

  function handlePointerMove(e: PointerEvent) {
    handleMove('move', e);
  }

  function handlePointerRawUpdate(e: PointerEvent) {
    handleMove('rawmove', e);
  }

  function handleMove(type: 'move' | 'rawmove', e: PointerEvent) {
    if (type === 'rawmove') {
      if (!globalConfig.editor.useRawMove || !isInStroke()) {
        return;
      }

      const start = VERBOSE_LOG_ENABLED ? performance.now() : 0;
      logDebug('handlePointerRawUpdate start');

      const canvasPosition = getCanvasMousePosition(e);
      lastStrokeCanvasPosition = canvasPosition;

      if (!isDrawableClick(e)) {
        setInteractStore('lastPointerOnCanvas', canvasPosition);
        finalizeStroke();
        logDebugWarn('handlePointerRawUpdate cancelled because not drawable click');
        return;
      }

      const toolCategory = getActiveToolCategory();
      if (perfCollector.isCollecting() && typeof toolCategory.behavior.onRawMove === 'function') {
        perfCollector.recordPointerInput(e.timeStamp);
      }

      operator.handleDraw(DrawState.rawmove, e, toolCategory, canvasPosition);

      if (VERBOSE_LOG_ENABLED) {
        logDebug(`handlePointerRawUpdate executed in ${performance.now() - start} ms`);
      }
      return;
    }

    const start = VERBOSE_LOG_ENABLED ? performance.now() : 0;
    logDebug('handlePointerMove start');

    const { canvasPosition, onCanvas } = updatePointerState(e);

    if (!isDrawableClick(e)) {
      // the gesture stops being drawable for more reasons than an operation taking the window: holding the
      // drag key does it too, and that key is the modifier undo is bound to. merely dropping the session
      // here would let the very undo this guards against through while the active stroke still holds the base
      // texture, and the pointerup that follows would find nothing open and never register the entry. so it
      // is ended rather than let go of - at the position `updatePointerState` just recorded. an operation
      // that finalized this gesture on its way in leaves nothing open, and this returns straight away.
      finalizeStroke();
      logDebugWarn('handlePointerMove cancelled because not drawable click');
      return;
    }

    if (onCanvas && !activeLayer().visible) {
      setInteractStore('strokeAreaCursor', 'not-allowed');
    } else {
      setInteractStore('strokeAreaCursor', 'none');
    }

    if (!isInStroke()) {
      logDebugWarn('handlePointerMove cancelled because not in stroke');
      return;
    }

    lastStrokeCanvasPosition = canvasPosition;

    const toolCategory = getActiveToolCategory();
    const usesRawMove = globalConfig.editor.useRawMove && typeof toolCategory.behavior.onRawMove === 'function';
    if (perfCollector.isCollecting() && !usesRawMove) {
      perfCollector.recordPointerInput(e.timeStamp);
    }

    operator.handleDraw(DrawState.move, e, toolCategory, canvasPosition);

    if (VERBOSE_LOG_ENABLED) {
      logDebug(`handlePointerMove executed in ${performance.now() - start} ms`);
    }
  }

  function handlePointerUp(e: PointerEvent) {
    if (!isInStroke()) return;
    const { canvasPosition } = updatePointerState(e);
    operator.handleDraw(DrawState.end, e, getActiveToolCategory(), canvasPosition);
    closeGesture();
  }

  function handlePointerCancel(e: PointerEvent) {
    if (!isInStroke()) return;
    const { canvasPosition } = updatePointerState(e);
    operator.handleDraw(DrawState.cancel, e, getActiveToolCategory(), canvasPosition);
    closeGesture();
  }

  /**
   * @description end a stroke that is still being drawn, as though the pointer had been lifted where it
   *   last was.
   *
   *   the tool's `onEnd` is what registers the stroke's history entry, so a stroke abandoned rather than
   *   ended would reach the file as pixels with no entry behind them - the image and undo would disagree
   *   the moment the project was reloaded.
   */
  function finalizeStroke() {
    if (!isInStroke()) return;
    operator.handleDraw(
      DrawState.end,
      new PointerEvent('pointerup'),
      getActiveToolCategory(),
      lastStrokeCanvasPosition ?? interactStore.lastPointerOnCanvas
    );
    closeGesture();
  }

  function isOnCanvas(canvasPosition: Vec2): boolean {
    const { width, height } = project.canvas.size;
    return canvasPosition.x >= 0 && canvasPosition.y >= 0 && canvasPosition.x <= width && canvasPosition.y <= height;
  }

  let innerArea: HTMLDivElement;
  let outerArea: HTMLDivElement | null = null;
  let unlistenFocusChanged: UnlistenFn | undefined = undefined;

  function isPointerOnStrokeDetectArea(target: EventTarget | null): boolean {
    if (!target || !(target instanceof Node)) return false;
    if (innerArea && innerArea.contains(target)) return true;
    return !!outerArea && outerArea.contains(target);
  }

  onMount(() => {
    outerArea = document.getElementById('outer-stroke-detect-area') as HTMLDivElement | null;

    innerArea!.addEventListener('pointerdown', handlePointerDown);
    outerArea!.addEventListener('pointerdown', handlePointerDown);

    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointermove', handlePointerMove);
    // @ts-ignore
    window.addEventListener('pointerrawupdate', handlePointerRawUpdate);
    window.addEventListener('pointercancel', handlePointerCancel);

    let disposed = false;
    platformWindow
      .getCurrentWindow()
      .onFocusChanged(({ payload: focused }) => {
        // an operation's own native dialog taking focus fires this. it already ended whatever stroke was
        // open, and cancelling into its layers now would undo work it has read.
        if (isBusy()) return;
        if (!focused) {
          operator.handleDraw(DrawState.cancel, new PointerEvent('pointercancel'), getActiveToolCategory(), { x: -1, y: -1 });
          closeGesture();
        } else {
          // pipetteのみ復帰時も戻す
          if (toolStore.activeToolCategory === 'pipette')
            operator.handleDraw(DrawState.cancel, new PointerEvent('pointercancel'), getActiveToolCategory(), { x: -1, y: -1 });
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlistenFocusChanged = fn;
      });

    onCleanup(() => {
      disposed = true;
      // the component is going away with a gesture still open; let go of its session so nothing stays
      // exclusive on behalf of a listener that no longer exists.
      closeGesture();
      innerArea?.removeEventListener('pointerdown', handlePointerDown);
      outerArea?.removeEventListener('pointerdown', handlePointerDown);

      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointermove', handlePointerMove);
      // @ts-ignore
      window.removeEventListener('pointerrawupdate', handlePointerRawUpdate);
      window.removeEventListener('pointercancel', handlePointerCancel);
      unlistenFocusChanged?.();
    });
  });

  return (
    <div
      id='interact-area'
      class={strokeArea}
      ref={(el) => (innerArea = el)}
      style={{
        width: `${canvasSize().width}px`,
        height: `${canvasSize().height}px`,
        cursor: interactStore.strokeAreaCursor,
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        // every item on this menu edits the project or starts an operation of its own, so the menu itself
        // is not offered while one is running.
        if (isBusy()) return;
        const position = getCanvasMousePosition(e);

        // selection
        if (isPositionWithinSelection(position)) {
          showContextMenu(
            [
              { type: 'label', label: 'selection' },
              {
                ...ContextMenuItems.BaseCopy,
                onSelect: async () => await clipboardCopy(),
              },
              {
                ...ContextMenuItems.BaseCut,
                onSelect: async () => await clipboardCut(),
              },
              {
                ...ContextMenuItems.BaseRemove,
                onSelect: async () => {
                  deleteSelectedArea();
                },
              },
              {
                ...ContextMenuItems.BaseInvertSelection,
                onSelect: async () => {
                  invertSelectionArea();
                },
              },
              {
                ...ContextMenuItems.BaseSelectionConvertToImage,
                onSelect: async () => {
                  await convertSelectionToImage(true);
                },
              },
              {
                ...ContextMenuItems.BaseSelectionCopyAsImage,
                onSelect: async () => {
                  await convertSelectionToImage(false);
                },
              },
            ],
            e
          );
        }
      }}
    />
  );
};

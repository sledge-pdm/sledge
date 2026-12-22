import { css } from '@acab/ecsstatic';
import { type Rect2D, TILE_SIZE } from '@sledge-pdm/engine';
import createRAF, { targetFPS } from '@solid-primitives/raf';
import { Component, createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { coordinateTransform } from '~/features/canvas/transform/UnifiedCoordinateTransform';
import { logSystemError, logSystemInfo } from '~/features/log/service';
import { perfCollector } from '~/features/perf';
import { initPerfRuntimeBridge } from '~/features/perf/runtimeBridge';
import { interactStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';
import { getProjectVersion, projectStore } from '~/stores/RuntimeProjectStore';
import { eventBus, Events } from '~/utils/EventBus';
import { canvasRenderer, disposeCanvasRenderer, initCanvasRenderer } from '~/webgl/CanvasRenderer';

export const notifyCanvasLayoutReady = (size: { width: number; height: number }) => {
  eventBus.emit('canvas:layoutReady', { newSize: size });
};

const webglCanvasStyle = css`
  position: absolute;
  z-index: var(--zindex-webgl-canvas);
`;

const WebGLCanvas: Component = () => {
  const LOG_LABEL = 'WebGLCanvas';
  let canvasEl!: HTMLCanvasElement;
  let lastRenderedTiles: TileBounds | null = null;

  const [updateRender, setUpdateRender] = createSignal(false);

  const [isRunning, startRenderLoop, stopRenderLoop] = createRAF(
    targetFPS(
      () => {
        const collecting = perfCollector.isCollecting();
        if (collecting) {
          perfCollector.pollGpuTimer();
        }
        if (updateRender()) {
          setUpdateRender(false);
          const gpuBegan = collecting ? perfCollector.beginRenderFrameGpuQuery() : false;
          const t0 = collecting ? performance.now() : 0;
          try {
            const { width, height } = projectStore.canvas.size;
            const visibleRect = computeVisibleCanvasRect(width, height, TILE_SIZE);
            lastRenderedTiles = visibleRect ? rectToTileBounds(visibleRect, width, height) : null;
            const stats = canvasRenderer?.render({ visibleRect });
            if (gpuBegan) perfCollector.endRenderFrameGpuQuery();
            if (collecting) {
              perfCollector.onRenderFrame({
                rendered: true,
                composeMs: performance.now() - t0,
                stats,
              });
            }
          } catch (error) {
            if (gpuBegan) perfCollector.abortRenderFrameGpuQuery();
            logSystemError('Failed to render WebGL frame.', { label: LOG_LABEL, details: [error] });
          }
        } else if (collecting) {
          perfCollector.onRenderFrame({ rendered: false });
        }
      },
      () => Number(globalConfig.performance.targetFPS) || 60
    )
  );

  const handleCanvasLayoutReady = (e: Events['canvas:layoutReady']) => {
    const { width, height } = e.newSize;
    try {
      canvasRenderer?.resize(width, height);
    } catch (error) {
      logSystemError('Failed to resize canvasRenderer after layout update', { label: LOG_LABEL, details: [error] });
    }
    setUpdateRender(true);
  };

  const handleUpdateReqEvent = (_e: Events['webgl:requestUpdate']) => {
    setUpdateRender(true);
  };

  const handleResumeRequest = (_e: Events['webgl:requestResume']) => {
    if (!isRunning()) {
      init();
    }
  };

  const init = () => {
    const { width, height } = projectStore.canvas.size;
    try {
      initCanvasRenderer(canvasEl, { width, height });
      setUpdateRender(true);
      startRenderLoop();
      logSystemInfo('Starting render loop', { label: LOG_LABEL, debugOnly: true });
    } catch (error) {
      logSystemError('Failed to initialize CanvasRenderer', { label: LOG_LABEL, details: [error] });
      disposeCanvasRenderer();
    }
  };

  onMount(() => {
    initPerfRuntimeBridge();
    init();
    eventBus.on('canvas:layoutReady', handleCanvasLayoutReady);
    eventBus.on('webgl:requestUpdate', handleUpdateReqEvent);
    eventBus.on('webgl:requestResume', handleResumeRequest);
  });

  createEffect(() => {
    perfCollector.setEnabled(globalConfig.debug.showPerformanceMonitor);
  });

  onCleanup(() => {
    disposeCanvasRenderer();
    stopRenderLoop();
    eventBus.off('canvas:layoutReady', handleCanvasLayoutReady);
    eventBus.off('webgl:requestUpdate', handleUpdateReqEvent);
    eventBus.off('webgl:requestResume', handleResumeRequest);
  });

  createEffect(() => {
    getProjectVersion();
    setUpdateRender(true);
  });

  createEffect(() => {
    interactStore.zoom;
    interactStore.offset.x;
    interactStore.offset.y;
    interactStore.offsetOrigin.x;
    interactStore.offsetOrigin.y;
    interactStore.rotation;
    interactStore.horizontalFlipped;
    interactStore.verticalFlipped;

    if (!lastRenderedTiles) return;
    const { width, height } = projectStore.canvas.size;
    const tightVis = computeVisibleCanvasRect(width, height, 0);
    if (!tightVis) {
      setUpdateRender(true);
      return;
    }
    const need = rectToTileBounds(tightVis, width, height);
    if (
      need.tx0 < lastRenderedTiles.tx0 ||
      need.ty0 < lastRenderedTiles.ty0 ||
      need.tx1 > lastRenderedTiles.tx1 ||
      need.ty1 > lastRenderedTiles.ty1
    ) {
      setUpdateRender(true);
    }
  });

  createEffect(() => {
    if (!isRunning()) {
      eventBus.emit('webgl:renderPaused', {});
    }
  });

  const imageRendering = () => {
    if (globalConfig.performance.canvasRenderingMode === 'adaptive') {
      return interactStore.zoom > 1 ? 'pixelated' : 'auto';
    }
    return globalConfig.performance.canvasRenderingMode;
  };

  return (
    <canvas
      ref={(el) => (canvasEl = el!)}
      class={webglCanvasStyle}
      style={{
        'image-rendering': imageRendering(),
      }}
    />
  );
};

export default WebGLCanvas;

interface TileBounds {
  tx0: number;
  ty0: number;
  tx1: number;
  ty1: number;
}

function computeVisibleCanvasRect(canvasW: number, canvasH: number, padPx: number): Rect2D | undefined {
  if (canvasW <= TILE_SIZE * 2 && canvasH <= TILE_SIZE * 2) return undefined;
  const areaEl = document.getElementById('canvas-area');
  if (!areaEl) return undefined;
  const rect = areaEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return undefined;

  const corners = [
    coordinateTransform.windowToCanvasVec2({ x: rect.left, y: rect.top }),
    coordinateTransform.windowToCanvasVec2({ x: rect.right, y: rect.top }),
    coordinateTransform.windowToCanvasVec2({ x: rect.left, y: rect.bottom }),
    coordinateTransform.windowToCanvasVec2({ x: rect.right, y: rect.bottom }),
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) return undefined;
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }

  const x0 = Math.max(0, Math.floor(minX) - padPx);
  const y0 = Math.max(0, Math.floor(minY) - padPx);
  const x1 = Math.min(canvasW, Math.ceil(maxX) + padPx);
  const y1 = Math.min(canvasH, Math.ceil(maxY) + padPx);

  if (x1 <= x0 || y1 <= y0) return undefined;
  if (x0 === 0 && y0 === 0 && x1 >= canvasW && y1 >= canvasH) return undefined;

  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function rectToTileBounds(rect: Rect2D, canvasW: number, canvasH: number): TileBounds {
  const maxTx = Math.max(0, Math.ceil(canvasW / TILE_SIZE) - 1);
  const maxTy = Math.max(0, Math.ceil(canvasH / TILE_SIZE) - 1);
  return {
    tx0: Math.max(0, Math.floor(rect.x / TILE_SIZE)),
    ty0: Math.max(0, Math.floor(rect.y / TILE_SIZE)),
    tx1: Math.min(maxTx, Math.floor((rect.x + rect.width - 1) / TILE_SIZE)),
    ty1: Math.min(maxTy, Math.floor((rect.y + rect.height - 1) / TILE_SIZE)),
  };
}

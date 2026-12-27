import { css } from '@acab/ecsstatic';
import { type RGBA, type ViewportFilterMode, type ViewportRenderSpec } from '@sledge-pdm/engine';
import { Component, createEffect, on, onCleanup, onMount } from 'solid-js';
import { canvasRenderRev, canvasSize, project } from '~/engine';
import type { CanvasRenderingMode } from '~/features/canvas/model';
import { coordinateTransform } from '~/features/canvas/transform/UnifiedCoordinateTransform';
import { logSystemError, logSystemInfo } from '~/features/log/service';
import { perfCollector } from '~/features/perf';
import { initPerfRuntimeBridge } from '~/features/perf/runtimeBridge';
import { interactStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';
import { type CanvasRenderer, canvasRenderer, disposeCanvasRenderer, initCanvasRenderer } from '~/webgl/CanvasRenderer';
import { getCanvasResumeRev, setCanvasRenderPaused } from '~/webgl/service';

const viewportCanvasStyle = css`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: var(--zindex-webgl-canvas);
`;

const CHECKER_OVERLAY_COLOR: RGBA = [0, 0, 0, 16]; // rgba(0, 0, 0, 0.063)
const FALLBACK_CANVAS_BASE_COLOR: RGBA = [255, 255, 255, 255];

const WebGLCanvas: Component = () => {
  const LOG_LABEL = 'WebGLCanvas';

  let canvasEl!: HTMLCanvasElement;
  let ownedRenderer: CanvasRenderer | undefined;

  let contentDirty = false;
  let viewportDirty = false;
  let rafId = 0;
  let lastRenderTime = 0;
  let disposed = false;

  let cssWidth = 0;
  let cssHeight = 0;
  let pixelWidth = 0;
  let pixelHeight = 0;
  let cachedBaseColor: RGBA = FALLBACK_CANVAS_BASE_COLOR;

  const refreshBackdropColor = (): boolean => {
    const next = readCssCanvasBaseColor(canvasEl);
    if (next[0] === cachedBaseColor[0] && next[1] === cachedBaseColor[1] && next[2] === cachedBaseColor[2] && next[3] === cachedBaseColor[3]) {
      return false;
    }
    cachedBaseColor = next;
    return true;
  };

  const updateViewportMetrics = (entry?: ResizeObserverEntry): boolean => {
    if (!canvasEl) return false;
    const rect = canvasEl.getBoundingClientRect();
    const nextCssW = rect.width > 0 ? rect.width : canvasEl.clientWidth;
    const nextCssH = rect.height > 0 ? rect.height : canvasEl.clientHeight;
    if (nextCssW <= 0 || nextCssH <= 0) return false;

    const dpr = window.devicePixelRatio || 1;
    const expectedPxW = nextCssW * dpr;
    const expectedPxH = nextCssH * dpr;
    let nextPxW = Math.max(1, Math.round(expectedPxW));
    let nextPxH = Math.max(1, Math.round(expectedPxH));

    // Use devicePixelContentBoxSize only when it agrees with cssSize * dpr within subpixel rounding tolerance,
    // guarding against Chromium/WebView2 cases where devicePixelContentBoxSize ignores zoom/DPR overrides.
    const dpBox = entry?.devicePixelContentBoxSize?.[0];
    if (
      dpBox &&
      dpBox.inlineSize > 0 &&
      dpBox.blockSize > 0 &&
      Math.abs(dpBox.inlineSize - expectedPxW) <= 2 &&
      Math.abs(dpBox.blockSize - expectedPxH) <= 2
    ) {
      nextPxW = Math.max(1, Math.round(dpBox.inlineSize));
      nextPxH = Math.max(1, Math.round(dpBox.blockSize));
    }

    const changed = nextCssW !== cssWidth || nextCssH !== cssHeight || nextPxW !== pixelWidth || nextPxH !== pixelHeight;
    cssWidth = nextCssW;
    cssHeight = nextCssH;
    pixelWidth = nextPxW;
    pixelHeight = nextPxH;
    return changed;
  };

  const buildViewportSpec = (): ViewportRenderSpec | undefined => {
    if (cssWidth <= 0 || cssHeight <= 0 || pixelWidth <= 0 || pixelHeight <= 0) {
      updateViewportMetrics();
    }
    if (cssWidth <= 0 || cssHeight <= 0 || pixelWidth <= 0 || pixelHeight <= 0) return undefined;

    const matrix = coordinateTransform.getTransformMatrix();
    const { width, height } = project.canvas.size;
    const zoom = interactStore.zoom;
    const effectiveDpr = pixelWidth / cssWidth;

    return {
      pixelWidth,
      pixelHeight,
      cssWidth,
      cssHeight,
      transform: [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f],
      filter: resolveViewportFilter(globalConfig.performance.canvasRenderingMode, zoom, effectiveDpr),
      backdrop: {
        baseColor: cachedBaseColor,
        checkerColor: CHECKER_OVERLAY_COLOR,
        checkerSize: computeCheckerSize(width, height, zoom),
      },
    };
  };

  const renderRafFrame = (now: number) => {
    const collecting = perfCollector.isCollecting();
    contentDirty = false;
    viewportDirty = false;
    lastRenderTime = now;
    const gpuBegan = collecting ? perfCollector.beginRenderFrameGpuQuery() : false;
    const t0 = collecting ? performance.now() : 0;
    try {
      const viewport = buildViewportSpec();
      const stats = viewport ? canvasRenderer?.render({ viewport }) : undefined;
      if (gpuBegan) perfCollector.endRenderFrameGpuQuery();
      if (collecting) {
        perfCollector.onRenderFrame({
          rendered: Boolean(stats),
          composeMs: performance.now() - t0,
          stats,
        });
      }
    } catch (error) {
      if (gpuBegan) perfCollector.abortRenderFrameGpuQuery();
      logSystemError('Failed to render WebGL frame.', { label: LOG_LABEL, details: [error] });
    }
  };

  const renderTick = (now: number) => {
    rafId = 0;
    if (disposed) return;

    const collecting = perfCollector.isCollecting();
    if (collecting) {
      perfCollector.pollGpuTimer();
    }

    const fps = Number(globalConfig.performance.targetFPS) || 60;
    const minIntervalMs = fps > 0 ? 1000 / fps : 0;
    const elapsed = now - lastRenderTime;

    // Viewport camera updates render on the current rAF so WebGL stays frame-locked with DOM/SVG overlays.
    const shouldRender = viewportDirty || (contentDirty && (minIntervalMs <= 0 || elapsed >= minIntervalMs - 0.5));

    if (shouldRender) {
      renderRafFrame(now);
    } else if (collecting) {
      perfCollector.onRenderFrame({ rendered: false });
    }

    if (contentDirty || viewportDirty || perfCollector.isCollecting()) {
      rafId = requestAnimationFrame(renderTick);
    }
  };

  // Synchronous before-paint render for ResizeObserver / DPR change / context restore so backing buffer never stretches for 1 frame.
  // Intentionally bypasses PerfCollector rAF frame recording and GPU timer queries to avoid skewing VSync frame cadence or leaking queries.
  const renderViewportSync = () => {
    if (disposed || !canvasRenderer || canvasRenderer.isDisposed()) {
      markViewportDirty();
      return;
    }
    const viewport = buildViewportSpec();
    if (!viewport) return;

    contentDirty = false;
    viewportDirty = false;
    lastRenderTime = performance.now();
    try {
      canvasRenderer.render({ viewport });
    } catch (error) {
      logSystemError('Failed to render WebGL frame.', { label: LOG_LABEL, details: [error] });
    }
    if (rafId !== 0 && !perfCollector.isCollecting()) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const scheduleFrame = () => {
    if (disposed || rafId !== 0) return;
    rafId = requestAnimationFrame(renderTick);
  };

  const markContentDirty = () => {
    contentDirty = true;
    scheduleFrame();
  };

  const markViewportDirty = () => {
    viewportDirty = true;
    scheduleFrame();
  };

  const init = () => {
    try {
      updateViewportMetrics();
      refreshBackdropColor();
      ownedRenderer = initCanvasRenderer(canvasEl, {
        width: Math.max(1, pixelWidth),
        height: Math.max(1, pixelHeight),
        onContextRestored: () => {
          if (disposed) return;
          coordinateTransform.clearRectCache();
          updateViewportMetrics();
          renderViewportSync();
        },
      });
      setCanvasRenderPaused(false);
      markViewportDirty();
      logSystemInfo('Initialized viewport-fixed WebGLCanvas renderer', { label: LOG_LABEL, debugOnly: true });
    } catch (error) {
      logSystemError('Failed to initialize CanvasRenderer', { label: LOG_LABEL, details: [error] });
      disposeCanvasRenderer(ownedRenderer);
      ownedRenderer = undefined;
      setCanvasRenderPaused(true);
    }
  };

  onMount(() => {
    initPerfRuntimeBridge();
    init();

    const handleResizeEntries = (entries: ResizeObserverEntry[]) => {
      if (disposed) return;
      coordinateTransform.clearRectCache();
      const entry = entries[entries.length - 1];
      if (updateViewportMetrics(entry)) {
        renderViewportSync();
      }
    };

    const cssObserver = new ResizeObserver(handleResizeEntries);
    cssObserver.observe(canvasEl);

    let dpObserver: ResizeObserver | undefined;
    try {
      dpObserver = new ResizeObserver(handleResizeEntries);
      dpObserver.observe(canvasEl, { box: 'device-pixel-content-box' });
    } catch {
      dpObserver?.disconnect();
      dpObserver = undefined;
    }

    let dprMediaQuery: MediaQueryList | undefined;
    const onDprChange = () => {
      if (disposed) return;
      coordinateTransform.clearRectCache();
      if (updateViewportMetrics()) {
        renderViewportSync();
      }
      watchDpr();
    };
    const watchDpr = () => {
      dprMediaQuery?.removeEventListener?.('change', onDprChange);
      dprMediaQuery = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      dprMediaQuery?.addEventListener?.('change', onDprChange, { once: true });
    };
    watchDpr();

    const schemeQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onThemeStyleMaybeChanged = () => {
      if (disposed) return;
      if (refreshBackdropColor()) {
        markViewportDirty();
      }
    };
    schemeQuery?.addEventListener?.('change', onThemeStyleMaybeChanged);

    const rootStyleObserver = new MutationObserver(onThemeStyleMaybeChanged);
    rootStyleObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });

    onCleanup(() => {
      cssObserver.disconnect();
      dpObserver?.disconnect();
      dprMediaQuery?.removeEventListener?.('change', onDprChange);
      schemeQuery?.removeEventListener?.('change', onThemeStyleMaybeChanged);
      rootStyleObserver.disconnect();
    });
  });

  createEffect(() => {
    const enabled = globalConfig.debug.showPerformanceMonitor;
    perfCollector.setEnabled(enabled);
    if (enabled) scheduleFrame();
  });

  createEffect(() => {
    globalConfig.general.theme;
    queueMicrotask(() => {
      if (disposed) return;
      if (refreshBackdropColor()) {
        markViewportDirty();
      }
    });
  });

  createEffect(
    on(
      getCanvasResumeRev,
      () => {
        if (!canvasRenderer || canvasRenderer.isDisposed()) {
          init();
        } else {
          markViewportDirty();
        }
      },
      { defer: true }
    )
  );

  onCleanup(() => {
    disposed = true;
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    disposeCanvasRenderer(ownedRenderer);
    ownedRenderer = undefined;
  });

  createEffect(() => {
    canvasRenderRev();
    markContentDirty();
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
    canvasSize();
    globalConfig.performance.canvasRenderingMode;
    markViewportDirty();
  });

  return <canvas ref={(el) => (canvasEl = el!)} class={viewportCanvasStyle} />;
};

export default WebGLCanvas;

function resolveViewportFilter(mode: CanvasRenderingMode, zoom: number, dpr: number): ViewportFilterMode {
  if (mode === 'pixelated') return 'nearest';
  const physicalScale = zoom * dpr;
  if (mode === 'crisp-edges') return physicalScale < 1 ? 'mipmap' : 'linear';
  return zoom >= 1 ? 'nearest' : physicalScale < 1 ? 'mipmap' : 'linear';
}

function computeCheckerSize(width: number, height: number, zoom: number): number {
  const safeZoom = Math.max(zoom, 0.0001);
  const shorter = width > height ? height : width;
  const effectiveShorter = shorter / safeZoom;
  if (!Number.isFinite(effectiveShorter) || effectiveShorter <= 0) return 1;
  const order = Math.floor(Math.log10(effectiveShorter)) - 1;
  const computed = Math.pow(10, order);
  return Math.min(100, Math.max(1, computed));
}

let colorParseCtx: CanvasRenderingContext2D | null | undefined;

function readCssCanvasBaseColor(el?: Element | null): RGBA {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return FALLBACK_CANVAS_BASE_COLOR;
  }
  const target = el ?? document.documentElement;
  const raw = getComputedStyle(target).getPropertyValue('--color-canvas').trim();
  if (!raw) return FALLBACK_CANVAS_BASE_COLOR;
  return parseCssColorToRgba(raw) ?? FALLBACK_CANVAS_BASE_COLOR;
}

function parseCssColorToRgba(cssColor: string): RGBA | undefined {
  const trimmed = cssColor.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) : 255;
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b) && !Number.isNaN(a)) {
        return [r, g, b, a];
      }
    } else if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255;
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b) && !Number.isNaN(a)) {
        return [r, g, b, a];
      }
    }
  }

  const rgbMatch = trimmed.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (rgbMatch) {
    const r = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[1]))));
    const g = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[2]))));
    const b = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[3]))));
    let a = 255;
    if (rgbMatch[4] !== undefined) {
      a = rgbMatch[4].endsWith('%')
        ? Math.max(0, Math.min(255, Math.round((parseFloat(rgbMatch[4]) / 100) * 255)))
        : Math.max(0, Math.min(255, Math.round(parseFloat(rgbMatch[4]) * 255)));
    }
    return [r, g, b, a];
  }

  if (colorParseCtx === undefined) {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    colorParseCtx = c.getContext('2d', { willReadFrequently: true });
  }
  if (!colorParseCtx) return undefined;
  colorParseCtx.clearRect(0, 0, 1, 1);
  colorParseCtx.fillStyle = trimmed;
  colorParseCtx.fillRect(0, 0, 1, 1);
  const d = colorParseCtx.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2], d[3]];
}

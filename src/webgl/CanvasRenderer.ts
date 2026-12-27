import type { ComposeStats, Rect2D, ViewportRenderSpec } from '@sledge-pdm/engine';
import { WebGLTileCompositor } from '@sledge-pdm/engine/webgl';
import { collectRenderOverlays, finalizeActiveStroke, project } from '~/engine';
import { logSystemError, logSystemWarn } from '~/features/log/service';
import { perfCollector } from '~/features/perf';
import { requestCanvasRender } from '~/webgl/service';

export let canvasRenderer: CanvasRenderer | undefined;

export interface InitCanvasRendererOptions {
  width?: number;
  height?: number;
  onContextRestored?: () => void;
}

export function initCanvasRenderer(canvas: HTMLCanvasElement, options: InitCanvasRendererOptions = {}): CanvasRenderer {
  if (canvasRenderer) {
    perfCollector.attachWebGL(null);
    canvasRenderer.dispose();
    canvasRenderer = undefined;
  }

  const width = options.width ?? Math.max(1, canvas.width || project.canvas.width);
  const height = options.height ?? Math.max(1, canvas.height || project.canvas.height);
  canvasRenderer = new CanvasRenderer(canvas, width, height, options.onContextRestored);
  perfCollector.attachWebGL(canvasRenderer.getGLContext());
  return canvasRenderer;
}

export function disposeCanvasRenderer(expected?: CanvasRenderer): void {
  if (!canvasRenderer) return;
  if (expected && canvasRenderer !== expected) return;
  perfCollector.attachWebGL(null);
  canvasRenderer.dispose();
  canvasRenderer = undefined;
}

export function getWebGLContext(): WebGL2RenderingContext | null {
  if (!canvasRenderer || canvasRenderer.isDisposed() || canvasRenderer.isContextLost()) {
    return null;
  }
  return canvasRenderer.getGLContext();
}

export class CanvasRenderer {
  private readonly compositor: WebGLTileCompositor;
  private readonly onContextRestoredCallback?: () => void;
  private includeBackground = true;
  private lastViewport: ViewportRenderSpec | undefined;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, width = 1, height = 1, onContextRestored?: () => void) {
    this.onContextRestoredCallback = onContextRestored;
    this.compositor = new WebGLTileCompositor(canvas, project.tiles, {
      gpuCacheMode: 'array-atlas',
      maxHotTiles: 1024,
      slotsPerPage: 64,
      onContextLost: () => {
        logSystemWarn('WebGL2 context lost.', { label: 'CanvasRenderer' });
        perfCollector.attachWebGL(null);
        finalizeActiveStroke();
      },
      onContextRestored: () => {
        try {
          perfCollector.attachWebGL(this.compositor.getGL());
          if (this.onContextRestoredCallback) {
            this.onContextRestoredCallback();
          } else if (this.lastViewport) {
            this.render({ viewport: this.lastViewport });
            requestCanvasRender('webglcontextrestored');
          } else {
            this.render();
            requestCanvasRender('webglcontextrestored');
          }
        } catch (error) {
          logSystemError('Failed to restore WebGL2 context.', { label: 'CanvasRenderer', details: [error] });
        }
      },
    });
    this.resizeViewport(width, height);
  }

  public setIncludeBackground(include: boolean): void {
    this.includeBackground = include;
  }

  public getIncludeBackground(): boolean {
    return this.includeBackground;
  }

  public getGLContext(): WebGL2RenderingContext {
    return this.compositor.getGL();
  }

  public getCompositor(): WebGLTileCompositor {
    return this.compositor;
  }

  public isContextLost(): boolean {
    return this.compositor.isContextLost();
  }

  public resizeViewport(pixelWidth: number, pixelHeight: number): void {
    this.checkDisposed();
    if (pixelWidth <= 0 || pixelHeight <= 0) return;
    this.compositor.resizeViewport(pixelWidth, pixelHeight);
  }

  public render(options?: { viewport?: ViewportRenderSpec; visibleRect?: Rect2D; useCompositeCache?: boolean }): ComposeStats | undefined {
    this.checkDisposed();
    const { width, height } = project.canvas.size;
    if (width <= 0 || height <= 0) return undefined;

    if (options?.viewport) {
      this.lastViewport = options.viewport;
    }

    const scene = project.buildRenderScene({ includeBackground: this.includeBackground });
    return this.compositor.compose(scene, {
      useCompositeCache: options?.useCompositeCache ?? true,
      visibleRect: options?.visibleRect,
      overlays: collectRenderOverlays(),
      viewport: options?.viewport ?? this.lastViewport,
    });
  }

  public readPixelsTopDown(): Uint8ClampedArray {
    this.checkDisposed();
    return project.canvas.readCompositedRgba({
      includeBackground: this.includeBackground,
      overlays: collectRenderOverlays(),
    });
  }

  public getMaxTextureSize(): number {
    return this.compositor.getMaxTextureSize();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.compositor.dispose();
    this.lastViewport = undefined;
    this.disposed = true;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  private checkDisposed(): void {
    if (this.disposed) {
      throw new Error('CanvasRenderer has been disposed');
    }
  }
}

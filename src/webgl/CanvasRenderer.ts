import type { ComposeStats, Rect2D } from '@sledge-pdm/engine';
import { WebGLTileCompositor } from '@sledge-pdm/engine/webgl';
import { collectRenderOverlays, finalizeActiveStroke, project } from '~/engine';
import { logSystemError, logSystemWarn } from '~/features/log/service';
import { perfCollector } from '~/features/perf';
import { requestCanvasRender } from '~/webgl/service';

export let canvasRenderer: CanvasRenderer | undefined;

export function initCanvasRenderer(canvas: HTMLCanvasElement, options: { width?: number; height?: number } = {}): CanvasRenderer {
  if (canvasRenderer) {
    canvasRenderer.dispose();
    canvasRenderer = undefined;
  }

  const width = options.width ?? project.canvas.width;
  const height = options.height ?? project.canvas.height;
  canvasRenderer = new CanvasRenderer(canvas, width, height);
  perfCollector.attachWebGL(canvasRenderer.getGLContext());
  return canvasRenderer;
}

export function disposeCanvasRenderer(): void {
  if (!canvasRenderer) return;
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
  private width = 0;
  private height = 0;
  private includeBackground = true;
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    width = 0,
    height = 0
  ) {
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
          this.render();
          requestCanvasRender('webglcontextrestored');
        } catch (error) {
          logSystemError('Failed to restore WebGL2 context.', { label: 'CanvasRenderer', details: [error] });
        }
      },
    });
    this.resize(width, height);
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

  public resize(width: number, height: number): void {
    this.checkDisposed();
    if (width <= 0 || height <= 0) return;
    if (width === this.width && height === this.height) return;

    this.width = width;
    this.height = height;

    this.compositor.resize(width, height);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
  }

  public render(options?: { visibleRect?: Rect2D; useCompositeCache?: boolean }): ComposeStats | undefined {
    this.checkDisposed();
    const { width, height } = project.canvas.size;
    if (width <= 0 || height <= 0) return undefined;
    if (width !== this.width || height !== this.height) {
      this.resize(width, height);
    }
    const scene = project.buildRenderScene({ includeBackground: this.includeBackground });
    return this.compositor.compose(scene, {
      useCompositeCache: options?.useCompositeCache ?? true,
      visibleRect: options?.visibleRect,
      overlays: collectRenderOverlays(),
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

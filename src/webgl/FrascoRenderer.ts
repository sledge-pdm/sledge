import type { Rect2D } from '@sledge-pdm/core';
import { TileFrascoEngine } from '@sledge-pdm/frasco';
import { projectSession } from '~/engine';
import { logSystemError, logSystemWarn } from '~/features/log/service';
import { updateFrascoCanvas } from '~/webgl/service';

export let frascoRenderer: FrascoRenderer | undefined;

export function initFrascoRenderer(canvas: HTMLCanvasElement, options: { width?: number; height?: number } = {}): FrascoRenderer {
  if (frascoRenderer) {
    frascoRenderer.dispose();
    frascoRenderer = undefined;
  }

  const width = options.width ?? projectSession.getState().canvasSize.width;
  const height = options.height ?? projectSession.getState().canvasSize.height;
  frascoRenderer = new FrascoRenderer(canvas, width, height);
  return frascoRenderer;
}

export function disposeFrascoRenderer(): void {
  if (!frascoRenderer) return;
  frascoRenderer.dispose();
  frascoRenderer = undefined;
}

/**
 * Thin viewport binding connecting an HTMLCanvasElement's WebGL2 TileFrascoEngine
 * to the singleton ProjectSession, with WebGL context loss/restore lifecycle management.
 */
export class FrascoRenderer {
  private readonly engine: TileFrascoEngine;
  private width = 0;
  private height = 0;
  private includeBaseLayer = true;
  private disposed = false;

  private readonly onContextLost = (e: Event) => {
    e.preventDefault();
    logSystemWarn('WebGL2 context lost.', { label: 'FrascoRenderer' });
    projectSession.handleContextLost();
  };

  private readonly onContextRestored = () => {
    try {
      projectSession.handleContextRestored();
      this.render();
      updateFrascoCanvas('webglcontextrestored');
    } catch (error) {
      logSystemError('Failed to restore WebGL2 context.', { label: 'FrascoRenderer', details: [error] });
    }
  };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    width = 0,
    height = 0
  ) {
    this.engine = new TileFrascoEngine(canvas, {
      gpuCacheMode: 'array-atlas',
      maxHotTiles: 1024,
      slotsPerPage: 64,
    });
    projectSession.attachEngine(this.engine);
    this.resize(width, height);

    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
  }

  public setIncludeBaseLayer(include: boolean): void {
    this.includeBaseLayer = include;
  }

  public getIncludeBaseLayer(): boolean {
    return this.includeBaseLayer;
  }

  public getGLContext(): WebGL2RenderingContext {
    return this.engine.getGL();
  }

  public getEngine(): TileFrascoEngine {
    return this.engine;
  }

  /**
   * Resize the HTMLCanvasElement viewport dimensions only.
   * Layer tile data lives in ProjectSession and is NEVER wiped on viewport resize.
   */
  public resize(width: number, height: number): void {
    this.checkDisposed();
    if (width <= 0 || height <= 0) return;
    if (width === this.width && height === this.height) return;

    this.width = width;
    this.height = height;

    this.canvas.width = width;
    this.canvas.height = height;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
  }

  public render(options?: { visibleRect?: Rect2D; useCompositeCache?: boolean }): void {
    this.checkDisposed();
    const { width, height } = projectSession.getState().canvasSize;
    if (width <= 0 || height <= 0) return;
    if (width !== this.width || height !== this.height) {
      this.resize(width, height);
    }
    projectSession.render({
      includeBaseLayer: this.includeBaseLayer,
      useCompositeCache: options?.useCompositeCache ?? true,
      visibleRect: options?.visibleRect,
    });
  }

  /** Return composed canvas pixels in top-down RGBA8 canvas coordinates. */
  public readPixelsTopDown(): Uint8ClampedArray {
    this.checkDisposed();
    return projectSession.renderCompositeRgbaSync({ includeBaseLayer: this.includeBaseLayer });
  }

  /** Alias preserved for exporters; returns top-down canvas-space RGBA8 pixels. */
  public readPixelsFlipped(): Uint8ClampedArray {
    return this.readPixelsTopDown();
  }

  public getMaxTextureSize(): number {
    return this.engine.getGL().getParameter(this.engine.getGL().MAX_TEXTURE_SIZE) as number;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored, false);
    if (projectSession.getEngine() === this.engine) {
      projectSession.detachEngine();
    }
    this.engine.dispose();
    this.disposed = true;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  private checkDisposed(): void {
    if (this.disposed) {
      throw new Error('FrascoRenderer has been disposed');
    }
  }
}

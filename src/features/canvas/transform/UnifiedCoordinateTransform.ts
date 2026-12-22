import { Vec2 } from '@sledge-pdm/engine';
import { canvasSize } from '~/engine';
import { logSystemWarn } from '~/features/log/service';
import { interactStore } from '~/stores/EditorStores';
import { CanvasPos, CoordinateTransform, WindowPos } from '~/types/CoordinateTypes';

/**
 * 統一座標変換システム
 * 目的: 全ての座標変換を単一のDOMMatrixで処理し、複雑性を削減
 */
export class UnifiedCoordinateTransform implements CoordinateTransform {
  private cachedMatrix: DOMMatrix | null = null;
  private cachedInverse: DOMMatrix | null = null;
  private lastZoom = Number.NaN;
  private lastOffsetX = Number.NaN;
  private lastOffsetY = Number.NaN;
  private lastOriginX = Number.NaN;
  private lastOriginY = Number.NaN;
  private lastRotation = Number.NaN;
  private lastFlipH = false;
  private lastFlipV = false;
  private lastWidth = -1;
  private lastHeight = -1;

  // #canvas-area の getBoundingClientRect キャッシュ
  private canvasAreaRectCache: DOMRect | null = null;
  private canvasAreaRectCacheTime = 0;
  private readonly RECT_CACHE_DURATION = 100; // 100ms

  private computeTransformMatrix(): DOMMatrix {
    const { zoom, offset, offsetOrigin, rotation, horizontalFlipped, verticalFlipped } = interactStore;
    const { width, height } = canvasSize();

    if (
      this.cachedMatrix &&
      this.lastZoom === zoom &&
      this.lastOffsetX === offset.x &&
      this.lastOffsetY === offset.y &&
      this.lastOriginX === offsetOrigin.x &&
      this.lastOriginY === offsetOrigin.y &&
      this.lastRotation === rotation &&
      this.lastFlipH === horizontalFlipped &&
      this.lastFlipV === verticalFlipped &&
      this.lastWidth === width &&
      this.lastHeight === height
    ) {
      return this.cachedMatrix;
    }

    const Matrix = globalThis.DOMMatrix ?? (globalThis as any).WebKitCSSMatrix;
    if (!Matrix) {
      logSystemWarn('DOMMatrix not available, using identity matrix', { label: 'UnifiedCoordinateTransform' });
      return new DOMMatrix();
    }

    const cx = width / 2;
    const cy = height / 2;
    const sx = horizontalFlipped ? -1 : 1;
    const sy = verticalFlipped ? -1 : 1;
    const totalOffsetX = offsetOrigin.x + offset.x;
    const totalOffsetY = offsetOrigin.y + offset.y;

    const matrix = new Matrix()
      .translate(totalOffsetX, totalOffsetY)
      .scale(zoom)
      .translate(cx, cy)
      .rotate(rotation)
      .scale(sx, sy)
      .translate(-cx, -cy);

    this.cachedMatrix = matrix;
    this.cachedInverse = null;
    this.lastZoom = zoom;
    this.lastOffsetX = offset.x;
    this.lastOffsetY = offset.y;
    this.lastOriginX = offsetOrigin.x;
    this.lastOriginY = offsetOrigin.y;
    this.lastRotation = rotation;
    this.lastFlipH = horizontalFlipped;
    this.lastFlipV = verticalFlipped;
    this.lastWidth = width;
    this.lastHeight = height;

    return matrix;
  }

  private computeInverseMatrix(): DOMMatrix {
    const matrix = this.computeTransformMatrix();
    if (this.cachedInverse) {
      return this.cachedInverse;
    }

    this.cachedInverse = matrix.inverse();
    return this.cachedInverse;
  }

  private canUseSimpleTransform(): boolean {
    const { rotation, horizontalFlipped, verticalFlipped, zoom } = interactStore;
    return rotation === 0 && !horizontalFlipped && !verticalFlipped && zoom > 0;
  }

  private applyMatrix(matrix: DOMMatrix, pos: { x: number; y: number }): { x: number; y: number } {
    const result = matrix.transformPoint(new DOMPoint(pos.x, pos.y));
    return { x: result.x, y: result.y };
  }

  public getCanvasAreaRect(): DOMRect | null {
    const now = Date.now();
    if (!this.canvasAreaRectCache || now - this.canvasAreaRectCacheTime > this.RECT_CACHE_DURATION) {
      const canvasAreaElement = document.getElementById('canvas-area');
      if (canvasAreaElement) {
        this.canvasAreaRectCache = canvasAreaElement.getBoundingClientRect();
        this.canvasAreaRectCacheTime = now;
      } else {
        this.canvasAreaRectCache = null;
      }
    }
    return this.canvasAreaRectCache;
  }

  private pageToCanvasAreaCoords(pagePos: { x: number; y: number }): { x: number; y: number } {
    const rect = this.getCanvasAreaRect();
    if (!rect) {
      logSystemWarn('canvas-area element not found, using page coordinates directly', {
        label: 'UnifiedCoordinateTransform',
        debugOnly: true,
      });
      return pagePos;
    }

    return {
      x: pagePos.x - rect.left,
      y: pagePos.y - rect.top,
    };
  }

  private canvasAreaToPageCoords(areaPos: { x: number; y: number }): { x: number; y: number } {
    const rect = this.getCanvasAreaRect();
    if (!rect) {
      logSystemWarn('canvas-area element not found, using area coordinates directly', {
        label: 'UnifiedCoordinateTransform',
        debugOnly: true,
      });
      return areaPos;
    }

    return {
      x: areaPos.x + rect.left,
      y: areaPos.y + rect.top,
    };
  }

  canvasToWindow(pos: CanvasPos): WindowPos {
    if (this.canUseSimpleTransform()) {
      const { zoom, offset, offsetOrigin } = interactStore;
      const result = {
        x: pos.x * zoom + offsetOrigin.x + offset.x,
        y: pos.y * zoom + offsetOrigin.y + offset.y,
      };
      return WindowPos.from(this.canvasAreaToPageCoords(result));
    }
    const result = this.applyMatrix(this.computeTransformMatrix(), pos);
    return WindowPos.from(this.canvasAreaToPageCoords(result));
  }

  windowToCanvas(pos: WindowPos): CanvasPos {
    const areaCoords = this.pageToCanvasAreaCoords(pos);
    if (this.canUseSimpleTransform()) {
      const { zoom, offset, offsetOrigin } = interactStore;
      return CanvasPos.from({
        x: (areaCoords.x - offsetOrigin.x - offset.x) / zoom,
        y: (areaCoords.y - offsetOrigin.y - offset.y) / zoom,
      });
    }
    return CanvasPos.from(this.applyMatrix(this.computeInverseMatrix(), areaCoords));
  }

  canvasToWindowForOverlay(pos: CanvasPos): WindowPos {
    if (this.canUseSimpleTransform()) {
      const { zoom, offset, offsetOrigin } = interactStore;
      return WindowPos.from({
        x: pos.x * zoom + offsetOrigin.x + offset.x,
        y: pos.y * zoom + offsetOrigin.y + offset.y,
      });
    }
    return WindowPos.from(this.applyMatrix(this.computeTransformMatrix(), pos));
  }

  getTransformMatrix(): DOMMatrix {
    return this.computeTransformMatrix();
  }

  public clearRectCache(): void {
    this.canvasAreaRectCache = null;
    this.canvasAreaRectCacheTime = 0;
  }

  public clearCache(): void {
    this.cachedMatrix = null;
    this.cachedInverse = null;
    this.lastZoom = Number.NaN;
    this.clearRectCache();
  }

  public canvasToWindowVec2(pos: Vec2): Vec2 {
    return WindowPos.toVec2(this.canvasToWindow(CanvasPos.from(pos)));
  }

  public windowToCanvasVec2(pos: Vec2): Vec2 {
    return CanvasPos.toVec2(this.windowToCanvas(WindowPos.from(pos)));
  }
}

export const coordinateTransform = new UnifiedCoordinateTransform();

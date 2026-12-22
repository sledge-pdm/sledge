import { computeMaskBounds, makeTileKey, TILE_SIZE, type Rect2D, type Size2D, type SparseTileSurface, type TileProvider } from '@sledge-pdm/engine';
import { project } from '~/engine';

export type SelectionBufferBBox = Rect2D;

export { computeMaskBounds as computeMaskBBox };

export function extractMaskedRgbaFromSurface(
  tiles: TileProvider,
  surface: SparseTileSurface,
  canvasSize: Size2D,
  mask: Uint8Array | null,
  bbox: Rect2D
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(bbox.width * bbox.height * 4);
  if (bbox.width <= 0 || bbox.height <= 0 || surface.tiles.size === 0) return out;

  const bx0 = Math.max(0, bbox.x);
  const by0 = Math.max(0, bbox.y);
  const bx1 = Math.min(canvasSize.width, bbox.x + bbox.width);
  const by1 = Math.min(canvasSize.height, bbox.y + bbox.height);
  if (bx1 <= bx0 || by1 <= by0) return out;

  const tx0 = Math.floor(bx0 / TILE_SIZE);
  const ty0 = Math.floor(by0 / TILE_SIZE);
  const tx1 = Math.floor((bx1 - 1) / TILE_SIZE);
  const ty1 = Math.floor((by1 - 1) / TILE_SIZE);

  for (let ty = ty0; ty <= ty1; ty++) {
    const tileOriginY = ty * TILE_SIZE;
    const gy0 = Math.max(by0, tileOriginY);
    const gy1 = Math.min(by1, tileOriginY + TILE_SIZE);
    for (let tx = tx0; tx <= tx1; tx++) {
      const tileId = surface.tiles.get(makeTileKey(tx, ty));
      if (!tileId) continue;
      const rawTile = tiles.getRawTile(tileId);
      if (!rawTile) continue;

      const tileOriginX = tx * TILE_SIZE;
      const gx0 = Math.max(bx0, tileOriginX);
      const gx1 = Math.min(bx1, tileOriginX + TILE_SIZE);

      if (!mask) {
        const spanBytes = (gx1 - gx0) * 4;
        for (let gy = gy0; gy < gy1; gy++) {
          const srcOff = ((gy - tileOriginY) * TILE_SIZE + (gx0 - tileOriginX)) * 4;
          const dstOff = ((gy - bbox.y) * bbox.width + (gx0 - bbox.x)) * 4;
          out.set(rawTile.subarray(srcOff, srcOff + spanBytes), dstOff);
        }
      } else {
        for (let gy = gy0; gy < gy1; gy++) {
          const maskRow = gy * canvasSize.width;
          const tileRow = (gy - tileOriginY) * TILE_SIZE;
          const outRow = (gy - bbox.y) * bbox.width;
          for (let gx = gx0; gx < gx1; gx++) {
            if (mask[maskRow + gx] === 0) continue;
            const srcOff = (tileRow + (gx - tileOriginX)) * 4;
            const dstOff = (outRow + (gx - bbox.x)) * 4;
            out[dstOff] = rawTile[srcOff];
            out[dstOff + 1] = rawTile[srcOff + 1];
            out[dstOff + 2] = rawTile[srcOff + 2];
            out[dstOff + 3] = rawTile[srcOff + 3];
          }
        }
      }
    }
  }

  return out;
}

export function extractSelectionBufferFromLayer(
  layerId: string,
  mask: Uint8Array,
  bbox?: Rect2D
): { buffer: Uint8ClampedArray; bbox: Rect2D } | undefined {
  const layer = project.layers.get(layerId);
  if (!layer) return undefined;
  const canvasSize = project.canvas.size;
  const targetBBox = bbox ?? computeMaskBounds(mask, canvasSize.width, canvasSize.height);
  if (!targetBBox) return undefined;

  const buffer = extractMaskedRgbaFromSurface(project.tiles, layer.surface, canvasSize, mask, targetBBox);
  return { buffer, bbox: targetBBox };
}

import type { Vec2 } from '@sledge-pdm/core';
import type { BrushShape } from '@sledge-pdm/frasco';

export interface BrushBitmaskShape {
  readonly width: number;
  readonly height: number;
  readonly offsetX: number;
  readonly offsetY: number;
  /** Row-major 0/1 mask matching the exact pixels stamped by TileFrascoEngine brush shaders. */
  readonly mask: Uint8Array;
  readonly prePositionTransform: (pos: Vec2) => Vec2;
}

/**
 * Pure-CPU exact brush point bitmask matching packages/frasco/src/shaders/brush.ts
 * (alignBrushPoint + CIRCLE_STAMP_POINT_FRAG_300ES / SQUARE_STAMP_POINT_FRAG_300ES).
 * Zero WebGL context required.
 */
export function buildBrushPointBitmask(shape: BrushShape, rawSize: number): BrushBitmaskShape {
  const size = Math.max(1, Math.round(rawSize));
  const isEven = size % 2 === 0;
  const isSquare = shape === 'square';
  const extent = isSquare ? (size - 1) / 2 : size / 2;

  // Match TileFrascoEngine.alignBrushPoint:
  // even size -> round(pos), odd size -> round(pos - 0.5) + 0.5 = floor(pos) + 0.5
  const prePositionTransform = isEven
    ? (pos: Vec2): Vec2 => ({ x: Math.round(pos.x), y: Math.round(pos.y) })
    : (pos: Vec2): Vec2 => ({ x: Math.round(pos.x - 0.5), y: Math.round(pos.y - 0.5) });

  // Place center in local box of dimension `size x size`
  const halfSpan = Math.floor(size / 2);
  const centerX = isEven ? halfSpan : halfSpan + 0.5;
  const centerY = isEven ? halfSpan : halfSpan + 0.5;
  const offsetX = -halfSpan;
  const offsetY = -halfSpan;

  const mask = new Uint8Array(size * size);
  const eps = 1e-5;
  for (let y = 0; y < size; y++) {
    const py = y + 0.5;
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      let inside: boolean;
      if (isSquare) {
        inside = Math.max(Math.abs(px - centerX), Math.abs(py - centerY)) <= extent + eps;
      } else {
        const dx = px - centerX;
        const dy = py - centerY;
        inside = Math.hypot(dx, dy) <= extent + eps;
      }
      if (inside) {
        mask[y * size + x] = 1;
      }
    }
  }

  return {
    width: size,
    height: size,
    offsetX,
    offsetY,
    mask,
    prePositionTransform,
  };
}

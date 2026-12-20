import { BlendMode, blendModeToIndex, RGBA, Size2D, Vec2 } from '@sledge-pdm/core';
import type { BrushStyle, EffectSpec } from '@sledge-pdm/frasco';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function blendChannel(src: number, dst: number, modeIdx: number): number {
  switch (modeIdx) {
    case 1: // multiply
      return src * dst;
    case 2: // screen
      return 1 - (1 - src) * (1 - dst);
    case 3: // overlay
      return dst < 0.5 ? 2 * src * dst : 1 - 2 * (1 - src) * (1 - dst);
    case 4: // softLight
      return src < 0.5 ? dst - (1 - 2 * src) * dst * (1 - dst) : dst + (2 * src - 1) * (Math.sqrt(dst) - dst);
    case 5: // hardLight
      return src < 0.5 ? 2 * src * dst : 1 - 2 * (1 - src) * (1 - dst);
    case 6: // linearLight
      return clamp01(dst + 2 * src - 1);
    case 7: // vividLight
      if (src < 0.5) {
        return src <= 1e-6 ? 0 : clamp01(1 - (1 - dst) / (2 * src));
      }
      return src >= 1 - 1e-6 ? 1 : clamp01(dst / (2 * (1 - src)));
    default: // normal
      return src;
  }
}

/**
 * Pure-CPU W3C Porter-Duff Source-Over layer compositor matching packages/frasco/src/shaders/blend.ts.
 * Layers are passed top-to-bottom (index 0 = topmost), matching sledge convention.
 */
export function composeLayersCpu(
  layersTopToBottom: ReadonlyArray<{ visible: boolean; opacity: number; blendMode: BlendMode; rgba: Uint8Array }>,
  canvasSize: Size2D,
  baseColor: RGBA
): Uint8Array {
  const { width, height } = canvasSize;
  const totalPx = width * height;
  const out = new Uint8Array(totalPx * 4);

  if (baseColor[3] > 0 || baseColor[0] > 0 || baseColor[1] > 0 || baseColor[2] > 0) {
    for (let i = 0; i < totalPx; i++) {
      const o = i * 4;
      out[o] = baseColor[0];
      out[o + 1] = baseColor[1];
      out[o + 2] = baseColor[2];
      out[o + 3] = baseColor[3];
    }
  }

  for (let li = layersTopToBottom.length - 1; li >= 0; li--) {
    const layer = layersTopToBottom[li];
    if (!layer.visible || layer.opacity <= 0) continue;
    const src = layer.rgba;
    const modeIdx = blendModeToIndex(layer.blendMode);
    const opacity = clamp01(layer.opacity);

    for (let i = 0; i < totalPx; i++) {
      const o = i * 4;
      const sa = (src[o + 3] / 255) * opacity;
      if (sa <= 0) continue;

      const da = out[o + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) {
        out[o] = 0;
        out[o + 1] = 0;
        out[o + 2] = 0;
        out[o + 3] = 0;
        continue;
      }

      const sr = src[o] / 255;
      const sg = src[o + 1] / 255;
      const sb = src[o + 2] / 255;
      const dr = out[o] / 255;
      const dg = out[o + 1] / 255;
      const db = out[o + 2] / 255;

      const br = modeIdx === 0 ? sr : blendChannel(sr, dr, modeIdx);
      const bg = modeIdx === 0 ? sg : blendChannel(sg, dg, modeIdx);
      const bb = modeIdx === 0 ? sb : blendChannel(sb, db, modeIdx);

      const csR = (1 - da) * sr + da * br;
      const csG = (1 - da) * sg + da * bg;
      const csB = (1 - da) * sb + da * bb;

      out[o] = clamp255(((sa * csR + da * (1 - sa) * dr) / outA) * 255);
      out[o + 1] = clamp255(((sa * csG + da * (1 - sa) * dg) / outA) * 255);
      out[o + 2] = clamp255(((sa * csB + da * (1 - sa) * db) / outA) * 255);
      out[o + 3] = clamp255(outA * 255);
    }
  }

  return out;
}

/** Pure-CPU nearest-neighbor thumbnail downscaler (top-down RGBA8). */
export function renderThumbnailCpu(rgba: Uint8Array, canvasSize: Size2D, thumbSize: Size2D): Uint8Array {
  const tw = Math.max(1, Math.round(thumbSize.width));
  const th = Math.max(1, Math.round(thumbSize.height));
  const out = new Uint8Array(tw * th * 4);
  if (canvasSize.width <= 0 || canvasSize.height <= 0 || rgba.byteLength < canvasSize.width * canvasSize.height * 4) {
    return out;
  }

  for (let y = 0; y < th; y++) {
    const sy = Math.min(canvasSize.height - 1, Math.floor(((y + 0.5) / th) * canvasSize.height));
    for (let x = 0; x < tw; x++) {
      const sx = Math.min(canvasSize.width - 1, Math.floor(((x + 0.5) / tw) * canvasSize.width));
      const si = (sy * canvasSize.width + sx) * 4;
      const di = (y * tw + x) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = rgba[si + 3];
    }
  }
  return out;
}

/** Pure-CPU anchor-preserving canvas resize for top-down RGBA8 buffer. */
export function resizeRgbaCpu(rgba: Uint8Array, oldSize: Size2D, newSize: Size2D, srcOrigin: Vec2, destOrigin: Vec2): Uint8Array {
  const oldW = Math.floor(oldSize.width);
  const oldH = Math.floor(oldSize.height);
  const newW = Math.floor(newSize.width);
  const newH = Math.floor(newSize.height);
  if (newW <= 0 || newH <= 0) return new Uint8Array(0);
  const out = new Uint8Array(newW * newH * 4);
  if (oldW <= 0 || oldH <= 0 || rgba.byteLength < oldW * oldH * 4) return out;

  const srcX = Math.floor(srcOrigin.x);
  const srcY = Math.floor(srcOrigin.y);
  const destX = Math.floor(destOrigin.x);
  const destY = Math.floor(destOrigin.y);

  const copyLeft = Math.max(0, destX - srcX);
  const copyTop = Math.max(0, destY - srcY);
  const copyRight = Math.min(newW, destX - srcX + oldW);
  const copyBottom = Math.min(newH, destY - srcY + oldH);
  if (copyLeft >= copyRight || copyTop >= copyBottom) return out;

  const rowBytes = (copyRight - copyLeft) * 4;
  for (let dy = copyTop; dy < copyBottom; dy++) {
    const sy = dy - destY + srcY;
    if (sy < 0 || sy >= oldH) continue;
    const sxFirst = copyLeft - destX + srcX;
    if (sxFirst < 0 || sxFirst + (copyRight - copyLeft) > oldW) continue;
    const srcIdx = (sy * oldW + sxFirst) * 4;
    const dstIdx = (dy * newW + copyLeft) * 4;
    out.set(rgba.subarray(srcIdx, srcIdx + rowBytes), dstIdx);
  }
  return out;
}

/** Pure-CPU FloatingMove commit matching TileFrascoEngine.commitFloatingToSurfaceSync. */
export function commitFloatingCpu(
  baseRgba: Uint8Array,
  liftedMaskFull: Uint8Array,
  floatingPixels: Uint8Array,
  floatingSize: Size2D,
  origin: Vec2,
  offset: Vec2,
  canvasSize: Size2D
): Uint8Array {
  const { width, height } = canvasSize;
  const full = new Uint8Array(baseRgba);
  const totalPx = width * height;

  for (let i = 0; i < totalPx; i++) {
    if (liftedMaskFull[i] > 127) {
      const off = i * 4;
      full[off] = 0;
      full[off + 1] = 0;
      full[off + 2] = 0;
      full[off + 3] = 0;
    }
  }

  const dx = Math.round(origin.x + offset.x);
  const dy = Math.round(origin.y + offset.y);
  for (let sy = 0; sy < floatingSize.height; sy++) {
    const ty = dy + sy;
    if (ty < 0 || ty >= height) continue;
    for (let sx = 0; sx < floatingSize.width; sx++) {
      const tx = dx + sx;
      if (tx < 0 || tx >= width) continue;
      const sOff = (sy * floatingSize.width + sx) * 4;
      const sa = floatingPixels[sOff + 3] / 255;
      if (sa <= 0) continue;

      const dOff = (ty * width + tx) * 4;
      const da = full[dOff + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) continue;

      const invSa = 1 - sa;
      full[dOff] = Math.min(255, Math.round((floatingPixels[sOff] * sa + full[dOff] * da * invSa) / outA));
      full[dOff + 1] = Math.min(255, Math.round((floatingPixels[sOff + 1] * sa + full[dOff + 1] * da * invSa) / outA));
      full[dOff + 2] = Math.min(255, Math.round((floatingPixels[sOff + 2] * sa + full[dOff + 2] * da * invSa) / outA));
      full[dOff + 3] = Math.min(255, Math.round(outA * 255));
    }
  }

  return full;
}

/** Pure-CPU fallback for GPU effects (used in headless unit tests when no WebGL2 canvas is attached). */
export function applyEffectCpu(rgba: Uint8Array, size: Size2D, spec: EffectSpec): { rgba: Uint8Array; size: Size2D } {
  const { width, height } = size;
  const totalPx = width * height;

  switch (spec.kind) {
    case 'flip': {
      const flipX = Boolean(spec.flipX);
      const flipY = Boolean(spec.flipY);
      if (!flipX && !flipY) return { rgba: new Uint8Array(rgba), size };
      const out = new Uint8Array(rgba.byteLength);
      for (let y = 0; y < height; y++) {
        const sy = flipY ? height - 1 - y : y;
        for (let x = 0; x < width; x++) {
          const sx = flipX ? width - 1 - x : x;
          const si = (sy * width + sx) * 4;
          const di = (y * width + x) * 4;
          out[di] = rgba[si];
          out[di + 1] = rgba[si + 1];
          out[di + 2] = rgba[si + 2];
          out[di + 3] = rgba[si + 3];
        }
      }
      return { rgba: out, size };
    }
    case 'rotate90': {
      const cw = spec.direction !== 'ccw';
      const outW = height;
      const outH = width;
      const out = new Uint8Array(outW * outH * 4);
      for (let y = 0; y < outH; y++) {
        for (let x = 0; x < outW; x++) {
          // Matches ROTATE_90_FRAG_300ES in top-down canvas coordinates:
          // cw:  src(x_s = y, y_s = height - 1 - x)
          // ccw: src(x_s = width - 1 - y, y_s = x)
          const sx = cw ? y : width - 1 - y;
          const sy = cw ? height - 1 - x : x;
          const si = (sy * width + sx) * 4;
          const di = (y * outW + x) * 4;
          out[di] = rgba[si];
          out[di + 1] = rgba[si + 1];
          out[di + 2] = rgba[si + 2];
          out[di + 3] = rgba[si + 3];
        }
      }
      return { rgba: out, size: { width: outW, height: outH } };
    }
    case 'invert': {
      const out = new Uint8Array(rgba.byteLength);
      for (let i = 0; i < totalPx; i++) {
        const o = i * 4;
        out[o] = 255 - rgba[o];
        out[o + 1] = 255 - rgba[o + 1];
        out[o + 2] = 255 - rgba[o + 2];
        out[o + 3] = rgba[o + 3];
      }
      return { rgba: out, size };
    }
    case 'grayscale': {
      const out = new Uint8Array(rgba.byteLength);
      const is601 = spec.standard === 'bt601';
      const wr = is601 ? 0.299 : 0.2126;
      const wg = is601 ? 0.587 : 0.7152;
      const wb = is601 ? 0.114 : 0.0722;
      for (let i = 0; i < totalPx; i++) {
        const o = i * 4;
        const g = Math.floor(rgba[o] * wr + rgba[o + 1] * wg + rgba[o + 2] * wb + 0.5);
        out[o] = g;
        out[o + 1] = g;
        out[o + 2] = g;
        out[o + 3] = rgba[o + 3];
      }
      return { rgba: out, size };
    }
    case 'brightnessContrast': {
      const out = new Uint8Array(rgba.byteLength);
      const b = Math.min(100, Math.max(-100, spec.brightness));
      const c = Math.min(100, Math.max(-100, spec.contrast));
      const bOff = (b / 100) * 255;
      const cFac = 1 + c / 100;
      for (let i = 0; i < totalPx; i++) {
        const o = i * 4;
        for (let ch = 0; ch < 3; ch++) {
          const adj = (rgba[o + ch] - 127.5) * cFac + 127.5 + bOff;
          out[o + ch] = Math.floor(Math.min(255, Math.max(0, adj)));
        }
        out[o + 3] = rgba[o + 3];
      }
      return { rgba: out, size };
    }
    case 'posterize': {
      const out = new Uint8Array(rgba.byteLength);
      const levels = Math.max(1, Math.min(32, Math.round(spec.levels ?? 4)));
      if (levels <= 1) {
        for (let i = 0; i < totalPx; i++) out[i * 4 + 3] = rgba[i * 4 + 3];
        return { rgba: out, size };
      }
      const stepVal = 255 / (levels - 1);
      for (let i = 0; i < totalPx; i++) {
        const o = i * 4;
        for (let ch = 0; ch < 3; ch++) {
          const q = Math.round(rgba[o + ch] / stepVal) * stepVal;
          out[o + ch] = Math.floor(Math.min(255, Math.max(0, q)));
        }
        out[o + 3] = rgba[o + 3];
      }
      return { rgba: out, size };
    }
    case 'dithering': {
      const out = new Uint8Array(rgba.byteLength);
      const levels = Math.max(2, Math.min(32, Math.round(spec.levels ?? 4)));
      const strength = Math.max(0, Math.min(1, spec.strength ?? 1));
      const stepVal = 255 / (levels - 1);
      const maxLevel = levels - 1;
      const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const o = (y * width + x) * 4;
          const threshold = bayer[(y % 4) * 4 + (x % 4)] / 16;
          const noise = (threshold - 0.5) * strength * stepVal;
          for (let ch = 0; ch < 3; ch++) {
            const lvl = Math.min(maxLevel, Math.max(0, Math.round((rgba[o + ch] + noise) / stepVal)));
            out[o + ch] = Math.floor(Math.min(255, Math.max(0, lvl * stepVal)));
          }
          out[o + 3] = rgba[o + 3];
        }
      }
      return { rgba: out, size };
    }
    case 'gaussianBlur': {
      const radius = spec.radius ?? 1;
      if (radius <= 0) return { rgba: new Uint8Array(rgba), size };
      const out = new Uint8Array(rgba.byteLength);
      const blurAlpha = spec.alphaMode === 'blur';
      const offsets: Array<[number, number, number]> = [
        [-1, -1, 1],
        [0, -1, 2],
        [1, -1, 1],
        [-1, 0, 2],
        [0, 0, 4],
        [1, 0, 2],
        [-1, 1, 1],
        [0, 1, 2],
        [1, 1, 1],
      ];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let sr = 0;
          let sg = 0;
          let sb = 0;
          let sa = 0;
          let wSum = 0;
          for (const [ox, oy, w] of offsets) {
            const nx = x + ox;
            const ny = y + oy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const si = (ny * width + nx) * 4;
            sr += rgba[si] * w;
            sg += rgba[si + 1] * w;
            sb += rgba[si + 2] * w;
            sa += rgba[si + 3] * w;
            wSum += w;
          }
          const di = (y * width + x) * 4;
          out[di] = Math.floor(sr / wSum);
          out[di + 1] = Math.floor(sg / wSum);
          out[di + 2] = Math.floor(sb / wSum);
          out[di + 3] = blurAlpha ? Math.floor(sa / wSum) : rgba[di + 3];
        }
      }
      return { rgba: out, size };
    }
  }
}

/** Pure-CPU fallback brush stroke commit (used only in headless unit tests without WebGL2). */
export function applyCpuBrushStroke(
  baseRgba: Uint8Array,
  canvasSize: Size2D,
  points: ReadonlyArray<Vec2>,
  style: BrushStyle,
  selectionMask?: Uint8Array
): Uint8Array {
  const { width, height } = canvasSize;
  const mask = new Uint8Array(width * height);
  const size = Math.max(1, Math.round(style.size));
  const isSquare = style.shape === 'square';
  const extent = isSquare ? (size - 1) / 2 : size / 2;
  const align = (pt: Vec2): Vec2 =>
    size % 2 === 0 ? { x: Math.round(pt.x), y: Math.round(pt.y) } : { x: Math.round(pt.x - 0.5) + 0.5, y: Math.round(pt.y - 0.5) + 0.5 };

  const stampPoint = (rawPt: Vec2) => {
    const c = align(rawPt);
    const pad = extent + 1;
    const x0 = Math.max(0, Math.floor(c.x - pad));
    const y0 = Math.max(0, Math.floor(c.y - pad));
    const x1 = Math.min(width - 1, Math.ceil(c.x + pad));
    const y1 = Math.min(height - 1, Math.ceil(c.y + pad));
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const inside = isSquare ? Math.max(Math.abs(px - c.x), Math.abs(py - c.y)) <= extent + 1e-5 : Math.hypot(px - c.x, py - c.y) <= extent + 1e-5;
        if (inside) mask[y * width + x] = 1;
      }
    }
  };

  for (let i = 0; i < points.length; i++) {
    if (i === 0) {
      stampPoint(points[0]);
    } else {
      const a = points[i - 1];
      const b = points[i];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(dist * 2));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        stampPoint({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
  }

  const out = new Uint8Array(baseRgba);
  const [cr, cg, cb, ca] = style.color;
  const opacity = clamp01(style.opacity);
  for (let i = 0; i < width * height; i++) {
    if (!mask[i]) continue;
    if (selectionMask && selectionMask[i] === 0) continue;
    const o = i * 4;
    out[o] = clamp255(out[o] + (cr - out[o]) * opacity);
    out[o + 1] = clamp255(out[o + 1] + (cg - out[o + 1]) * opacity);
    out[o + 2] = clamp255(out[o + 2] + (cb - out[o + 2]) * opacity);
    out[o + 3] = clamp255(out[o + 3] + (ca - out[o + 3]) * opacity);
  }
  return out;
}

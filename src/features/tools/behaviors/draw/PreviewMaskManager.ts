import { BrushBitmaskShape, buildBrushPointBitmask, maskToSvgPath, type BrushShape } from '@sledge-pdm/engine';

export type PreviewShape = {
  bitmaskShape: BrushBitmaskShape;
  svgPath: string;
};

class PreviewMaskManager {
  private stores = new Map<string, PreviewShape>();

  get(shape: BrushShape, size: number): PreviewShape | undefined {
    const normalizedSize = Math.max(1, Math.round(size));
    const key = `${shape}-${normalizedSize}`;
    const cached = this.stores.get(key);
    if (cached) return cached;

    const bitmaskShape = buildBrushPointBitmask(shape, normalizedSize);
    const svgPath = maskToSvgPath(bitmaskShape.mask, bitmaskShape.width, bitmaskShape.height, 0, 0);
    const created: PreviewShape = { bitmaskShape, svgPath };
    this.stores.set(key, created);
    return created;
  }
}

export const previewMaskManager = new PreviewMaskManager();

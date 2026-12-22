import { BrushBitmaskShape, buildBrushPointBitmask, maskToSvgPath, type BrushShape } from '@sledge-pdm/engine';
import { PathCmdList } from '~/types/PathCommand';

export type PreviewShape = {
  bitmaskShape: BrushBitmaskShape;
  svgPath: string;
  pathCmds: PathCmdList;
};

const MAX_CACHE_ENTRIES = 64;

class PreviewMaskManager {
  private stores = new Map<string, PreviewShape>();

  get(shape: BrushShape, size: number): PreviewShape | undefined {
    const normalizedSize = Math.max(1, Math.round(size));
    const key = `${shape}-${normalizedSize}`;
    const cached = this.stores.get(key);
    if (cached) {
      this.stores.delete(key);
      this.stores.set(key, cached);
      return cached;
    }

    const bitmaskShape = buildBrushPointBitmask(shape, normalizedSize);
    const svgPath = maskToSvgPath(bitmaskShape.mask, bitmaskShape.width, bitmaskShape.height, 0, 0);
    const created: PreviewShape = {
      bitmaskShape,
      svgPath,
      pathCmds: PathCmdList.parse(svgPath),
    };
    if (this.stores.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.stores.keys().next().value;
      if (oldestKey !== undefined) this.stores.delete(oldestKey);
    }
    this.stores.set(key, created);
    return created;
  }
}

export const previewMaskManager = new PreviewMaskManager();

import { Layer, toUint8Array } from '@sledge-pdm/core';
import { projectSession } from '~/engine';
import { Exporter } from '~/features/io/export/exporter/Exporter';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { create_opacity_mask, mask_to_path } from '~/utils/wasm';
import { frascoRenderer } from '~/webgl/FrascoRenderer';

export class SVGExporter extends Exporter {
  async canvasToBlob(_quality?: number, scale: number = 1): Promise<Blob> {
    const { width, height } = projectStore.canvas.size;
    if (width > 128 || height > 128) {
      throw new Error('SVG export is only supported for images 128x128 or smaller');
    }

    const includeBaseLayer = frascoRenderer ? frascoRenderer.getIncludeBaseLayer() : true;
    const buffer = projectSession.renderCompositeRgbaSync({ includeBaseLayer });
    return this.buildSvgBlob(buffer, width, height, scale);
  }

  async layerToBlob(layer: Layer, _quality?: number, scale: number = 1): Promise<Blob> {
    const { width, height } = projectStore.canvas.size;
    if (width > 128 || height > 128) {
      throw new Error('SVG export is only supported for images 128x128 or smaller');
    }

    const buffer = projectSession.exportLayerRgbaSync(layer.id);
    return this.buildSvgBlob(buffer, width, height, scale);
  }

  private buildSvgBlob(buffer: Uint8ClampedArray, width: number, height: number, scale: number): Blob {
    const mask = create_opacity_mask(toUint8Array(buffer), width, height);
    const svgPath = mask_to_path(mask, width, height, 0, 0);
    const scaledWidth = Math.round(width * scale);
    const scaledHeight = Math.round(height * scale);

    const svgContent = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${scaledWidth}" height="${scaledHeight}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <clipPath id="clipPath">
    <path d="${svgPath}" fill="black" />
  </clipPath>
  <path d="${svgPath}" fill="black" />
</svg>`;

    return new Blob([svgContent], { type: 'image/svg+xml' });
  }
}

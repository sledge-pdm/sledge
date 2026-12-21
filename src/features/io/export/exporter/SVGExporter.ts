import { createOpacityMask, Layer, maskToSvgPath, toUint8Array } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { Exporter } from '~/features/io/export/exporter/Exporter';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { canvasRenderer } from '~/webgl/CanvasRenderer';

export class SVGExporter extends Exporter {
  async canvasToBlob(_quality?: number, scale: number = 1): Promise<Blob> {
    const { width, height } = projectStore.canvas.size;
    if (width > 128 || height > 128) {
      throw new Error('SVG export is only supported for images 128x128 or smaller');
    }

    const includeBackground = canvasRenderer ? canvasRenderer.getIncludeBackground() : true;
    const buffer = project.canvas.readCompositedRgba({ includeBackground });
    return this.buildSvgBlob(buffer, width, height, scale);
  }

  async layerToBlob(layer: Layer, _quality?: number, scale: number = 1): Promise<Blob> {
    const { width, height } = projectStore.canvas.size;
    if (width > 128 || height > 128) {
      throw new Error('SVG export is only supported for images 128x128 or smaller');
    }

    const buffer = project.layers.readRgba(layer.id);
    return this.buildSvgBlob(buffer, width, height, scale);
  }

  private buildSvgBlob(buffer: Uint8ClampedArray, width: number, height: number, scale: number): Blob {
    const mask = createOpacityMask(toUint8Array(buffer), width, height);
    const svgPath = maskToSvgPath(mask, width, height, 0, 0);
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

import { encode as encodeWebp } from '@jsquash/webp';
import { Layer } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { Exporter, getScaledBuffer } from '~/features/io/export/exporter/Exporter';
import { canvasRenderer } from '~/webgl/CanvasRenderer';

export class LosslessWebPExporter extends Exporter {
  async canvasToBlob(_quality?: number, scale: number = 1): Promise<Blob> {
    const includeBackground = canvasRenderer ? canvasRenderer.getIncludeBackground() : true;
    const buffer = new Uint8ClampedArray(project.canvas.readCompositedRgba({ includeBackground }));
    const scaledBuffer = getScaledBuffer(buffer, scale);
    const webpBuffer = await encodeWebp(scaledBuffer, { lossless: 1 });
    return new Blob([new Uint8Array(webpBuffer)], { type: 'image/webp' });
  }

  async layerToBlob(layer: Layer, _quality?: number, scale: number = 1): Promise<Blob> {
    const buffer = new Uint8ClampedArray(project.layers.readRgba(layer.id));
    const scaledBuffer = getScaledBuffer(buffer, scale);
    const webpBuffer = await encodeWebp(scaledBuffer, { lossless: 1 });
    return new Blob([new Uint8Array(webpBuffer)], { type: 'image/webp' });
  }
}

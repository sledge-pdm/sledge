import { encode as encodeWebp } from '@jsquash/webp';
import { Layer } from '@sledge-pdm/core';
import { projectSession } from '~/engine';
import { Exporter, getScaledBuffer } from '~/features/io/export/exporter/Exporter';
import { frascoRenderer } from '~/webgl/FrascoRenderer';

export class LosslessWebPExporter extends Exporter {
  async canvasToBlob(_quality?: number, scale: number = 1): Promise<Blob> {
    const includeBaseLayer = frascoRenderer ? frascoRenderer.getIncludeBaseLayer() : true;
    const buffer = new Uint8ClampedArray(projectSession.renderCompositeRgbaSync({ includeBaseLayer }));
    const scaledBuffer = getScaledBuffer(buffer, scale);
    const webpBuffer = await encodeWebp(scaledBuffer, { lossless: 1 });
    return new Blob([new Uint8Array(webpBuffer)], { type: 'image/webp' });
  }

  async layerToBlob(layer: Layer, _quality?: number, scale: number = 1): Promise<Blob> {
    const buffer = new Uint8ClampedArray(projectSession.exportLayerRgbaSync(layer.id));
    const scaledBuffer = getScaledBuffer(buffer, scale);
    const webpBuffer = await encodeWebp(scaledBuffer, { lossless: 1 });
    return new Blob([new Uint8Array(webpBuffer)], { type: 'image/webp' });
  }
}

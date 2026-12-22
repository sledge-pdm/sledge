import { project } from '~/engine';
import { logSystemWarn } from '~/features/log/service';
import { canvasRenderer } from '~/webgl/CanvasRenderer';

export class CanvasThumbnailGenerator {
  private off: OffscreenCanvas | undefined;

  generateCanvasThumbnail(width: number, height: number): ImageData | undefined {
    try {
      if (width <= 0 || height <= 0) return undefined;
      const includeBackground = canvasRenderer ? canvasRenderer.getIncludeBackground() : true;
      const rendered = project.canvas.renderThumbnailRgba({ width, height }, { includeBackground });
      if (!rendered) return undefined;
      const clamped = new Uint8ClampedArray(rendered.rgba.byteLength);
      clamped.set(rendered.rgba);
      if (typeof ImageData !== 'undefined') {
        return new ImageData(clamped, rendered.width, rendered.height);
      }
      return {
        data: clamped,
        width: rendered.width,
        height: rendered.height,
        colorSpace: 'srgb',
      } as ImageData;
    } catch (err) {
      logSystemWarn('CanvasThumbnailGenerator.generateCanvasThumbnail suppressed error.', {
        label: 'CanvasThumbnailGenerator',
        details: [err],
      });
      return undefined;
    }
  }

  generateCanvasThumbnailBlob(width: number, height: number): Promise<Blob> {
    try {
      const img = this.generateCanvasThumbnail(width, height);
      if (!img) return Promise.resolve(new Blob());

      if (!this.off) {
        this.off = new OffscreenCanvas(img.width, img.height);
      } else {
        this.off.width = img.width;
        this.off.height = img.height;
      }
      const ctx = this.off.getContext('2d', { willReadFrequently: true });
      if (!ctx) return Promise.resolve(new Blob());
      ctx.putImageData(img, 0, 0);
      return this.off.convertToBlob();
    } catch (err) {
      logSystemWarn('CanvasThumbnailGenerator.generateCanvasThumbnailBlob suppressed error.', {
        label: 'CanvasThumbnailGenerator',
        details: [err],
      });
      return Promise.resolve(new Blob());
    }
  }
}

export const canvasThumbnailGenerator = new CanvasThumbnailGenerator();

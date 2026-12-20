import { projectSession } from '~/engine';
import { logSystemWarn } from '~/features/log/service';
import { frascoRenderer } from '~/webgl/FrascoRenderer';

export class CanvasThumbnailGenerator {
  private off: OffscreenCanvas | undefined;

  generateCanvasThumbnail(width: number, height: number): ImageData | undefined {
    try {
      if (width <= 0 || height <= 0) return undefined;
      const includeBaseLayer = frascoRenderer ? frascoRenderer.getIncludeBaseLayer() : true;
      return projectSession.renderCanvasThumbnailSync({ width, height }, includeBaseLayer);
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

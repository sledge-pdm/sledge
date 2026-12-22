import { css } from '@acab/ecsstatic';
import { Layer, Size2D } from '@sledge-pdm/engine';
import { color } from '@sledge-pdm/ui';
import { Component, createEffect, createMemo, onCleanup } from 'solid-js';
import { project } from '~/engine';
import { perfCollector } from '~/features/perf';
import { getLayerSurfaceRevision, projectStore } from '~/stores/RuntimeProjectStore';
import { calcPreviewSize } from '~/utils/ThumbnailUtils';

const canvas = css`
  width: 100%;
  height: 100%;
  image-rendering: crisp-edges;
`;

interface Props {
  layer: Layer;
  sizingMode: 'width-based' | 'height-based';
  referenceSize: number;
  maxWidth?: number;
  maxHeight?: number;
  fitMode?: 'contain' | 'cover';
  withBorder?: boolean;
  onClick?: (e: MouseEvent) => void;
}

const LayerPreview: Component<Props> = (props: Props) => {
  let canvasRef: HTMLCanvasElement | undefined;
  let ctx: CanvasRenderingContext2D | null = null;
  let rafId = 0;
  let hasRenderedOnce = false;

  const size = createMemo<Size2D>(() => {
    const canvasSize = {
      width: projectStore.canvas.size.width,
      height: projectStore.canvas.size.height,
    };
    return calcPreviewSize({
      canvasSize,
      sizingMode: props.sizingMode,
      referenceSize: props.referenceSize,
      fitMode: props.fitMode,
      maxWidth: props.maxWidth,
      maxHeight: props.maxHeight,
    });
  });

  const performUpdate = () => {
    if (!canvasRef || !ctx || !props.layer) return;
    const previewWidth = Math.round(size().width);
    const previewHeight = Math.round(size().height);
    if (previewWidth <= 0 || previewHeight <= 0) return;

    const collecting = perfCollector.isCollecting();
    const t0 = collecting ? performance.now() : 0;

    if (canvasRef.width !== previewWidth || canvasRef.height !== previewHeight) {
      canvasRef.width = previewWidth;
      canvasRef.height = previewHeight;
      canvasRef.style.width = `${previewWidth}px`;
      canvasRef.style.height = `${previewHeight}px`;
    }

    const rendered = project.layers.renderThumbnailRgba(props.layer.id, {
      width: previewWidth,
      height: previewHeight,
    });
    if (rendered) {
      const clamped = new Uint8ClampedArray(rendered.rgba.byteLength);
      clamped.set(rendered.rgba);
      ctx.putImageData(new ImageData(clamped, rendered.width, rendered.height), 0, 0);
    } else {
      ctx.clearRect(0, 0, previewWidth, previewHeight);
    }

    if (collecting) {
      perfCollector.recordPhaseOnActiveOp('thumbnail', performance.now() - t0);
    }
  };

  const scheduleUpdate = () => {
    if (!hasRenderedOnce) {
      hasRenderedOnce = true;
      performUpdate();
      return;
    }
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      performUpdate();
    });
  };

  onCleanup(() => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  });

  createEffect(() => {
    const layerId = props.layer?.id;
    if (!layerId) return;
    getLayerSurfaceRevision(layerId);
    size();
    projectStore.canvas.size.width;
    projectStore.canvas.size.height;
    scheduleUpdate();
  });

  const gridSize = () => 8;

  return (
    <div
      style={{
        display: 'flex',
        width: 'fit-content',
        height: 'fit-content',
        'background-color': color.canvas,
        'z-index': 'var(--zindex-layer-preview)',
      }}
    >
      <canvas
        class={canvas}
        ref={(el) => {
          canvasRef = el;
          ctx = canvasRef.getContext('2d');
          performUpdate();
        }}
        style={{
          'image-rendering': 'pixelated',
          'background-image': `url(/assets/patterns/CheckerboardPattern.svg)`,
          'background-size': `${gridSize() * 2}px ${gridSize() * 2}px`,
          'background-position': `0 0, ${gridSize()}px ${gridSize()}px`,
          border: props.withBorder ? `1px solid ${color.canvasBorder}` : undefined,
        }}
        onClick={(e) => {
          if (props.onClick) props.onClick(e);
        }}
      />
    </div>
  );
};

export default LayerPreview;

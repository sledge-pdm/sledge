import { css } from '@acab/ecsstatic';
import { Component, createMemo } from 'solid-js';
import { canvasSize } from '~/engine';
import { interactStore } from '~/stores/EditorStores';
import { CanvasImages } from '../overlays/images/CanvasImages';
import { StrokeCanvas } from './StrokeCanvas';
import WebGLCanvas from './WebGLCanvas';

const canvasStackContainer = css`
  position: relative;
  overflow: visible;
  background-color: var(--color-canvas);
`;
const canvasStack = css`
  position: relative;
  shape-rendering: crispEdges;
  image-rendering: pixelated;
`;
const checkerboardOverlay = css`
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  background-image: repeating-conic-gradient(from 90deg, rgba(0, 0, 0, 0.063) 0% 25%, transparent 0% 50%);
`;

const CanvasStack: Component = () => {
  const gridSize = createMemo(() => {
    const { width, height } = canvasSize();

    const zoom = Math.max(interactStore.zoom, 0.0001);
    const shorter = width > height ? height : width;
    const effectiveShorter = shorter / zoom;
    if (!Number.isFinite(effectiveShorter) || effectiveShorter <= 0) return 1;
    const order = Math.floor(Math.log10(effectiveShorter)) - 1;
    const computed = Math.pow(10, order);
    return Math.min(100, Math.max(1, computed));
  });

  return (
    <div
      class={canvasStackContainer}
      style={{
        width: `${canvasSize().width}px`,
        height: `${canvasSize().height}px`,
      }}
    >
      <div
        id='canvas-stack'
        class={canvasStack}
        style={{
          width: `${canvasSize().width}px`,
          height: `${canvasSize().height}px`,
        }}
      >
        <div
          class={checkerboardOverlay}
          style={{
            'background-size': `${gridSize() * 2}px ${gridSize() * 2}px`,
          }}
        />
        <WebGLCanvas />
        <StrokeCanvas />
        <CanvasImages />
      </div>
    </div>
  );
};

export default CanvasStack;

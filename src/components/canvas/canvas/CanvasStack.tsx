import { css } from '@acab/ecsstatic';
import { Component } from 'solid-js';
import { canvasSize } from '~/engine';
import { CanvasImages } from '../overlays/images/CanvasImages';
import { StrokeCanvas } from './StrokeCanvas';

const canvasStackContainer = css`
  position: relative;
  overflow: visible;
  pointer-events: none;
`;

const canvasStack = css`
  position: relative;
  pointer-events: none;
  shape-rendering: crispEdges;
  image-rendering: pixelated;
`;

const CanvasStack: Component = () => {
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
        <StrokeCanvas />
        <CanvasImages />
      </div>
    </div>
  );
};

export default CanvasStack;

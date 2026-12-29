import { css } from '@acab/ecsstatic';
import { Vec2 } from '@sledge-pdm/engine';
import { Component } from 'solid-js';

const root = css`
  position: fixed;
  top: 0;
  left: 0;
  touch-action: none;
  pointer-events: none;
  z-index: calc(var(--zindex-canvas-error-overlay) - 1);
`;

const bar = css`
  display: block;
  position: absolute;
  backdrop-filter: invert();
`;

interface Props {
  mousePos: Vec2;
  size?: number;
}

const CrossCursor: Component<Props> = (props) => {
  const size = () => props.size ?? 11;
  const half = () => size() / 2;

  return (
    <div
      class={root}
      style={{
        'margin-top': `-${half()}px`,
        'margin-left': `-${half()}px`,
        width: `${size()}px`,
        height: `${size()}px`,
        translate: `${props.mousePos.x}px ${props.mousePos.y}px`,
      }}
    >
      <div class={bar} style={{ width: `${size()}px`, height: '1px', top: `${half()}px`, left: '0.5px' }} />
      <div class={bar} style={{ width: '1px', height: `${size()}px`, top: '0.5px', left: `${half()}px` }} />
    </div>
  );
};

export default CrossCursor;

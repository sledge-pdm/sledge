import { css } from '@acab/ecsstatic';
import { Component, Show } from 'solid-js';
import FrameResizeMenu from '~/components/canvas/overlays/resize_frame/FrameResizeMenu';
import { historyRev, project } from '~/engine';
import { tryRedo, tryUndo } from '~/features/history';
import { interactStore } from '~/stores/EditorStores';

const topRightNav = css`
  display: flex;
  flex-direction: row;
  gap: 36px;
  padding: 36px;
  position: absolute;
  right: 0px;
  top: 0px;
`;

const undoRedoContainer = css`
  display: flex;
  flex-direction: column;
  align-content: center;
  align-items: center;
  padding: 12px;
  z-index: calc(var(--zindex-canvas-resize-frame) + 10);
  pointer-events: auto;
`;

const historyActionIcon = css`
  display: flex;
  flex-direction: column;
  width: 16px;
  height: 16px;
  image-rendering: pixelated;
  shape-rendering: crispEdges;
  align-content: center;
  align-items: center;
  backdrop-filter: invert();
`;

const bottomRightNav = css`
  display: flex;
  flex-direction: row;
  position: absolute;
  background-color: #000000a0;
  border: 1px solid var(--color-border);
  right: 8px;
  bottom: 8px;
`;

const CanvasControls: Component = () => {
  const activeCanUndo = () => {
    historyRev();
    return project.history.canUndo;
  };
  const activeCanRedo = () => {
    historyRev();
    return project.history.canRedo;
  };

  return (
    <>
      <div class={topRightNav}>
        <svg width='0' height='0'>
          <defs>
            <clipPath id='clipPath-undo'>
              <path
                d='M 2 5 L 3 5 L 3 4 L 1 4 L 1 3 L 0 3 L 0 2 L 1 2 L 1 1 L 3 1 L 3 0 L 2 0 L 2 2 L 7 2 L 7 8 L 1 8 L 1 7 L 8 7 L 8 3 L 2 3 L 2 5 Z'
                fill='black'
                transform='scale(2)'
              />
            </clipPath>

            <clipPath id='clipPath-redo'>
              <path
                d='M 5 1 L 7 1 L 7 2 L 8 2 L 8 3 L 7 3 L 7 4 L 5 4 L 5 5 L 6 5 L 6 3 L 0 3 L 0 7 L 7 7 L 7 8 L 1 8 L 1 2 L 6 2 L 6 0 L 5 0 L 5 1 Z'
                fill='black'
                transform='scale(2)'
              />
            </clipPath>
          </defs>
        </svg>
        <div
          class={undoRedoContainer}
          style={{
            cursor: activeCanUndo() ? 'pointer' : 'unset',
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            tryUndo();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopImmediatePropagation();
          }}
        >
          <div
            class={historyActionIcon}
            style={{
              'clip-path': 'url(#clipPath-undo)',
              opacity: activeCanUndo() ? '1.0' : '0.3',
            }}
          />
        </div>
        <div
          class={undoRedoContainer}
          style={{
            cursor: activeCanRedo() ? 'pointer' : 'unset',
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            tryRedo();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopImmediatePropagation();
          }}
        >
          <div
            class={historyActionIcon}
            style={{
              'clip-path': 'url(#clipPath-redo)',
              opacity: activeCanRedo() ? '1.0' : '0.3',
            }}
          />
        </div>
      </div>

      <Show when={interactStore.isCanvasSizeFrameMode}>
        <div class={bottomRightNav} style={{ 'z-index': 'calc(var(--zindex-canvas-resize-frame) + 10)' }}>
          <FrameResizeMenu />
        </div>
      </Show>
    </>
  );
};

export default CanvasControls;

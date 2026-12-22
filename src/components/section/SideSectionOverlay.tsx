import { css } from '@acab/ecsstatic';
import { color } from '@sledge-pdm/ui';
import { Component, createEffect, Show } from 'solid-js';
import ScrollFadeContainer from '~/components/global/common/ScrollFadeContainer';
import { getTabContent } from '~/features/config/TabContentController';
import { saveEditorStateImmediate } from '~/features/io/editor/save';
import { SIDE_SECTION_WIDTH_LIMITS } from '~/stores/editor/AppearanceStore';
import { appearanceStore, setAppearanceStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';

const container = css`
  display: flex;
  height: 100%;
  box-sizing: border-box;
  pointer-events: all;
  overflow: visible;
  z-index: var(--zindex-side-section);
`;

const sideAreaRoot = css`
  position: relative;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  overflow-x: visible;
  background-color: var(--color-background);
  z-index: var(--zindex-side-section);
`;

const resizeHandle = css`
  position: absolute;
  top: 0;
  bottom: 0;
  width: 6px;
  cursor: ew-resize;
  touch-action: none;
  z-index: calc(var(--zindex-side-section) + 1);
`;

const sideAreaContentWrapper = css`
  display: flex;
  flex-direction: column;
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  right: 0;
  padding-top: 16px;
  padding-bottom: 20px;
  overflow-y: auto;

  &::-webkit-scrollbar {
    width: 2px;
    background-color: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background-color: transparent;
  }

  &:hover::-webkit-scrollbar-thumb {
    background-color: #888;
  }
`;

const sideAreaContent = css`
  display: flex;
  flex-direction: column;
  overflow-x: visible;
  gap: 8px;
  padding-left: 10px;
  padding-right: 10px;
`;

interface Props {
  side: 'leftSide' | 'rightSide';
}

const SideSectionsOverlay: Component<Props> = (props) => {
  createEffect(() => {
    if (!globalConfig.debug.showPerformanceMonitor && appearanceStore[props.side].content === 'performance') {
      setAppearanceStore(props.side, 'content', undefined);
    }
  });

  let activePointerId: number | undefined;
  let dragStartX = 0;
  let dragStartWidth = 0;

  const onResizePointerDown = (e: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    activePointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartWidth = appearanceStore[props.side].width;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onResizePointerMove = (e: PointerEvent) => {
    if (activePointerId !== e.pointerId) return;
    const dx = e.clientX - dragStartX;
    const rawWidth = props.side === 'leftSide' ? dragStartWidth + dx : dragStartWidth - dx;
    const limits = SIDE_SECTION_WIDTH_LIMITS[props.side];
    const nextWidth = Math.max(limits.min, Math.min(limits.max, Math.round(rawWidth)));
    // the width goes to the store rather than onto the element. the style binding below rewrites the
    // element's width every time the panel is reopened, so a width kept only on the element is lost there.
    setAppearanceStore(props.side, 'width', nextWidth);
  };

  const finishResize = (e: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (activePointerId !== e.pointerId) return;
    activePointerId = undefined;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    saveEditorStateImmediate(['appearanceStore']);
  };

  return (
    <div
      class={container}
      style={{
        'flex-direction': props.side === 'leftSide' ? 'row' : 'row-reverse',
        left: props.side === 'leftSide' ? '0' : 'unset',
        right: props.side === 'rightSide' ? '0' : 'unset',
      }}
    >
      <div
        id={`side-sections-${props.side}`}
        class={sideAreaRoot}
        style={{
          display: appearanceStore[props.side].content ? 'flex' : 'none',
          width: appearanceStore[props.side].content ? `${appearanceStore[props.side].width}px` : '0px',
          'border-right': props.side === 'leftSide' && appearanceStore[props.side].content ? `1px solid ${color.borderSecondary}` : '',
          'border-left': props.side === 'rightSide' && appearanceStore[props.side].content ? `1px solid ${color.borderSecondary}` : '',
        }}
      >
        <ScrollFadeContainer class={sideAreaContentWrapper}>
          <div class={sideAreaContent}>
            <Show when={appearanceStore[props.side].content}>{getTabContent(appearanceStore[props.side].content!)()}</Show>
          </div>
        </ScrollFadeContainer>
        <div
          class={resizeHandle}
          style={props.side === 'leftSide' ? { right: '-3px' } : { left: '-3px' }}
          onPointerDown={onResizePointerDown}
          onPointerMove={onResizePointerMove}
          onPointerUp={finishResize}
          onPointerCancel={finishResize}
          onLostPointerCapture={finishResize}
        />
      </div>
    </div>
  );
};

export default SideSectionsOverlay;

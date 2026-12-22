import { Component, createEffect, onMount, Show } from 'solid-js';

import { css } from '@acab/ecsstatic';
import { color } from '@sledge-pdm/ui';
import interact from 'interactjs';
import ScrollFadeContainer from '~/components/global/common/ScrollFadeContainer';
import { getTabContent } from '~/features/config/TabContentController';
import { saveEditorStateImmediate } from '~/features/io/editor/save';
import { SIDE_SECTION_WIDTH_LIMITS } from '~/stores/editor/AppearanceStore';
import { appearanceStore, setAppearanceStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';
import { eventBus } from '~/utils/EventBus';

export const notifySideSectionSideChanged = () => {
  eventBus.emit('window:sideSectionSideChanged', {});
};

const container = css`
  display: flex;
  height: 100%;
  box-sizing: border-box;
  pointer-events: all;
  overflow: visible;
  z-index: var(--zindex-side-section);
`;

const sideAreaRoot = css`
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  overflow-x: visible;
  background-color: var(--color-background);
  z-index: var(--zindex-side-section);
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

  onMount(() => {
    interact('#side-sections-leftSide').resizable({
      edges: { right: true, left: false },
      modifiers: [
        interact.modifiers.restrictSize({
          min: { width: SIDE_SECTION_WIDTH_LIMITS.leftSide.min, height: -1 },
          max: { width: SIDE_SECTION_WIDTH_LIMITS.leftSide.max, height: -1 },
        }),
      ],
      listeners: {
        move: function (event) {
          // the width goes to the store rather than onto the element. the style binding below rewrites the
          // element's width every time the panel is reopened, so a width kept only on the element is lost there.
          setAppearanceStore('leftSide', 'width', event.rect.width);
          notifySideSectionSideChanged();
        },
        end: function () {
          saveEditorStateImmediate(['appearanceStore']);
        },
      },
    });
    interact('#side-sections-rightSide').resizable({
      edges: { right: false, left: true },
      modifiers: [
        interact.modifiers.restrictSize({
          min: { width: SIDE_SECTION_WIDTH_LIMITS.rightSide.min, height: -1 },
          max: { width: SIDE_SECTION_WIDTH_LIMITS.rightSide.max, height: -1 },
        }),
      ],
      listeners: {
        move: function (event) {
          setAppearanceStore('rightSide', 'width', event.rect.width);
          notifySideSectionSideChanged();
        },
        end: function () {
          saveEditorStateImmediate(['appearanceStore']);
        },
      },
    });
  });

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
      </div>
    </div>
  );
};

export default SideSectionsOverlay;

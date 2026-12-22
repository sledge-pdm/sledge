import { css } from '@acab/ecsstatic';
import { CleanupFn } from '@atlaskit/pragmatic-drag-and-drop/dist/types/internal-types';
import { draggable, dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { color, Slider } from '@sledge-pdm/ui';
import { Component, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { isTabControl, SectionControlsItem, SectionTab, SectionTabControl } from '~/config/SectionTabConfig';
import { fitCanvasInVisibleArea, getMaxZoom, getMinZoom, zoomTowardAreaCenter } from '~/features/canvas';
import { toggleTabContent } from '~/features/config/TabContentController';
import { moveTabControl } from '~/features/config/TabControlController';
import { appearanceStore, interactStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';
import { ensureDropLine, getDropCandidates, getDropIndex, hideDropLine, setDraggingCursor, updateDropLine } from '~/utils/dndUtils';

const controlsRoot = css`
  display: flex;
  flex-direction: column;
  box-sizing: content-box;
  width: 28px;
  justify-content: start;
  align-items: center;
  background-color: var(--color-controls);
  z-index: var(--zindex-side-section);
`;

const controlsList = css`
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  align-items: center;
`;

const reorderArea = css`
  display: flex;
  flex-direction: column;
  width: 100%;
  flex: 1;
  position: relative;
  touch-action: none; /* keep pen/scroll from cancelling reorder */
`;

const itemRoot = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  transform: rotate(180deg);
  width: 100%;
  padding-top: 14px;
  padding-bottom: 14px;
  box-sizing: content-box;

  cursor: pointer;

  &:hover {
    background-color: var(--color-surface);
  }
  &:hover > p {
    color: var(--color-accent);
  }
`;

// takes the free space as its own box, so the drop line right after it lands on the bottom group.
const controlsSpacer = css`
  display: flex;
  width: 100%;
  flex: 1;
`;

const label = css`
  font-family: ZFB09;
  font-size: 8px;
  white-space: nowrap;
  writing-mode: vertical-lr;
  color: var(--color-on-background);
  opacity: 0.75;
`;

const labelActive = css`
  font-family: ZFB09;
  font-size: 8px;
  white-space: nowrap;
  writing-mode: vertical-lr;
  color: var(--color-accent);
  opacity: 1;
`;

const zoomContainer = css`
  height: 170px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
`;

const zoomLabelContainer = css`
  writing-mode: vertical-lr;
  vertical-align: middle;
  white-space: nowrap;
  height: 72px;
`;

const zoomSliderContainer = css`
  display: flex;
  flex-direction: row;
  height: 100%;
  justify-content: center;
  margin-bottom: 12px;
`;

interface ItemProps {
  side: 'leftSide' | 'rightSide';
  control: SectionTabControl | SectionTab;
  draggable?: boolean;
}

const ControlItem: Component<ItemProps> = (props) => {
  const { side, control } = props;
  let itemEl: HTMLDivElement | undefined;
  const [isDragging, setIsDragging] = createSignal(false);

  const selected = () => appearanceStore[side].content === control;

  let cleanup: CleanupFn | undefined;
  onMount(() => {
    if (!props.draggable || !itemEl) return;
    cleanup = draggable({
      element: itemEl,
      getInitialData: () => ({ type: 'section-control', id: control, fromSide: side }),
      onDragStart: () => {
        setIsDragging(true);
        setDraggingCursor(true);
      },
      onDrop: () => {
        setIsDragging(false);
        setDraggingCursor(false);
      },
    });
  });
  onCleanup(() => cleanup?.());

  return (
    <div
      class={itemRoot}
      ref={(el) => (itemEl = el)}
      data-control-id={props.draggable ? String(control) : undefined}
      onClick={() => {
        if (props.draggable && isDragging()) return;
        toggleTabContent(side, control);
      }}
    >
      <p class={selected() ? labelActive : label}>{control}.</p>
    </div>
  );
};

interface Props {
  side: 'leftSide' | 'rightSide';
}

const isControlVisible = (side: 'leftSide' | 'rightSide', item: SectionControlsItem) => {
  if (!isTabControl(item)) return true;
  if (item === 'performance' && !globalConfig.debug.showPerformanceMonitor) return false;
  return appearanceStore[side].controlsVisibility?.[item] !== false;
};

const visibleControlsBySide = (side: 'leftSide' | 'rightSide') => appearanceStore[side].controls.filter((control) => isControlVisible(side, control));

const SideSectionControls: Component<Props> = (props) => {
  let listEl: HTMLDivElement | undefined;
  let dropLineEl: HTMLDivElement | null = null;

  const getCandidates = (containerEl: HTMLElement, sourceId: SectionTabControl) =>
    getDropCandidates(containerEl, '[data-control-id]', String(sourceId), (el) => el.dataset.controlId);
  let cleanup: CleanupFn | undefined;

  onMount(() => {
    if (!listEl) return;
    cleanup = dropTargetForElements({
      element: listEl,
      canDrop: ({ source }) => {
        const data = source.data as { type?: string };
        return data?.type === 'section-control';
      },
      onDrop: ({ source, location }) => {
        const data = source.data as { type?: string; id?: SectionTabControl; fromSide?: 'leftSide' | 'rightSide' };
        if (data?.type !== 'section-control' || !data.id || !data.fromSide || !listEl) return;

        const fromSide = data.fromSide;
        const toSide = props.side;
        const visibleFrom = visibleControlsBySide(fromSide);
        const fromIndex = visibleFrom.indexOf(data.id);
        if (fromIndex < 0) return;

        const candidates = getCandidates(listEl, data.id);
        const toIndex = getDropIndex(candidates, location.current.input.clientY);
        if (fromSide === toSide && toIndex === fromIndex) return;

        const nextTargetTabs = toSide === fromSide ? appearanceStore[toSide].controls.filter((c) => c !== data.id) : appearanceStore[toSide].controls;
        const visibleTarget = nextTargetTabs.filter((control) => isControlVisible(toSide, control));
        const targetIndex = toIndex >= visibleTarget.length ? nextTargetTabs.length : Math.max(0, nextTargetTabs.indexOf(visibleTarget[toIndex]));

        moveTabControl(data.id, toSide, targetIndex);
        hideDropLine(dropLineEl);
      },
      onDrag: ({ source, location }) => {
        const data = source.data as { type?: string; id?: SectionTabControl; fromSide?: 'leftSide' | 'rightSide' };
        if (data?.type !== 'section-control' || !data.id || !data.fromSide || !listEl) return;
        const candidates = getCandidates(listEl, data.id);
        const toIndex = getDropIndex(candidates, location.current.input.clientY);
        const visibleFrom = visibleControlsBySide(data.fromSide);
        const fromIndex = visibleFrom.indexOf(data.id);
        if (data.fromSide === props.side && toIndex === fromIndex) {
          hideDropLine(dropLineEl);
          return;
        }

        dropLineEl = ensureDropLine(listEl, dropLineEl);
        updateDropLine(dropLineEl, listEl, candidates, toIndex, 1);
      },
      onDragLeave: () => {
        hideDropLine(dropLineEl);
      },
    });
  });

  onCleanup(() => cleanup?.());

  return (
    <div
      id={`side-section-control-${props.side}`}
      class={controlsRoot}
      style={{
        // a plain divider, not a bevel: the top-light / bottom-shadow pair assumes a light from above
        // and says nothing about a vertical edge. it also has to read against the canvas area when the
        // side panel is closed, which a translucent colour composited onto this element cannot do.
        // same token as the panel's own edge so the two lines match when the panel is open.
        'border-right': props.side === 'leftSide' ? `1px solid ${color.borderSecondary}` : 'none',
        'border-left': props.side === 'rightSide' ? `1px solid ${color.borderSecondary}` : 'none',
      }}
    >
      <div class={controlsList}>
        <div class={reorderArea} ref={(el) => (listEl = el)}>
          <For each={visibleControlsBySide(props.side)}>
            {(item) =>
              isTabControl(item) ? (
                <ControlItem side={props.side} control={item} draggable={true} />
              ) : (
                // counted as a drop candidate so that a drop above or below it decides the group
                <div class={controlsSpacer} data-control-id={item} />
              )
            }
          </For>
        </div>

        <Show when={props.side === 'rightSide'}>
          <div class={zoomContainer}>
            <p class={zoomLabelContainer}>x {(interactStore.zoom / interactStore.initialZoom).toFixed(2)}</p>
            <div class={zoomSliderContainer}>
              <Slider
                orientation='vertical'
                appearance='simple'
                labelMode='none'
                value={interactStore.zoom}
                min={getMinZoom()}
                max={getMaxZoom()}
                wheelSpin={true}
                wheelStep={0.1}
                allowFloat={true}
                dblClickResetValue={interactStore.initialZoom}
                onChange={(v) => {
                  // centeringCanvas();
                  zoomTowardAreaCenter(v);
                }}
                onDoubleClick={() => {
                  fitCanvasInVisibleArea();
                }}
              />
            </div>
          </div>
        </Show>
      </div>
    </div>
  );
};

export default SideSectionControls;

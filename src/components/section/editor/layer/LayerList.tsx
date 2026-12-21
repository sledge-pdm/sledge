import { css } from '@acab/ecsstatic';
import { CleanupFn } from '@atlaskit/pragmatic-drag-and-drop/dist/types/internal-types';
import { dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { clsx } from '@sledge-pdm/ui';
import { Component, createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import LayerListButtonsRow from '~/components/section/editor/layer/row/LayerListButtonsRow';
import LayerListPropsRow from '~/components/section/editor/layer/row/LayerListPropsRow';
import SectionItem from '~/components/section/SectionItem';
import { allLayers, reorderLayer } from '~/features/layer';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { ensureDropLine, getDropCandidates, getDropIndex, hideDropLine, updateDropLine } from '~/utils/dndUtils';
import { sectionContent } from '../../SectionStyles';
import CanvasBackgroundItem from './CanvasBackgroundItem';
import LayerItem from './LayerItem';

const layerListSectionContent = css`
  padding-left: 8px;
  padding-right: 4px;
  padding-top: 2px;
  margin-top: 8px;
`;

const layerList = css`
  display: flex;
  flex-direction: column;
  width: 100%;
  position: relative;
  gap: 4px;
  margin-top: 8px;
  width: 100%;
`;

const selectionInfo = css`
  font-family: ZFB03B;
  /* color: var(--color-muted); */
  width: 100%;
  text-align: end;
  margin-top: 8px;
`;

const LayerList: Component = () => {
  const [items, setItems] = createSignal(allLayers());
  let listEl: HTMLDivElement | undefined;
  let dropLineEl: HTMLDivElement | null = null;

  createEffect(() => {
    setItems(allLayers());
  });

  const getDropIndexForLayer = (sourceId: string, clientY: number) => {
    if (!listEl) return -1;
    const candidates = getDropCandidates(listEl, '[data-layer-id]', sourceId, (el) => el.dataset.layerId);
    return getDropIndex(candidates, clientY);
  };

  let cleanup: CleanupFn | undefined;

  onMount(() => {
    if (!listEl) return;
    cleanup = dropTargetForElements({
      element: listEl,
      canDrop: ({ source }) => {
        const data = source.data as { type?: string };
        return data?.type === 'layer';
      },
      onDrop: ({ source, location }) => {
        const data = source.data as { type?: string; id?: string };
        if (data?.type !== 'layer' || !data.id) return;
        const layers = allLayers();
        const fromIndex = layers.findIndex((layer) => layer.id === data.id);
        if (fromIndex < 0) return;
        const toIndex = getDropIndexForLayer(data.id, location.current.input.clientY);
        if (toIndex < 0 || toIndex === fromIndex) return;
        reorderLayer(fromIndex, toIndex);
        hideDropLine(dropLineEl);
      },
      onDrag: ({ source, location }) => {
        const data = source.data as { type?: string; id?: string };
        if (data?.type !== 'layer' || !data.id || !listEl) return;
        const layers = allLayers();
        const fromIndex = layers.findIndex((layer) => layer.id === data.id);
        if (fromIndex < 0) return;
        const candidates = getDropCandidates(listEl, '[data-layer-id]', data.id, (el) => el.dataset.layerId);
        const toIndex = getDropIndex(candidates, location.current.input.clientY);
        if (toIndex < 0 || toIndex === fromIndex) {
          hideDropLine(dropLineEl);
          return;
        }
        dropLineEl = ensureDropLine(listEl, dropLineEl);
        updateDropLine(dropLineEl, listEl, candidates, toIndex, 3);
      },
      onDragLeave: () => {
        hideDropLine(dropLineEl);
      },
    });
  });

  onCleanup(() => cleanup?.());

  return (
    <SectionItem title='layers.'>
      <div class={clsx(sectionContent, layerListSectionContent)}>
        <LayerListButtonsRow onUpdate={(type) => setItems(allLayers())} />
        <LayerListPropsRow />

        <Show when={projectStore.layers.state.selected.size > 0}>
          <p class={selectionInfo}>{projectStore.layers.state.selected.size} layers selected.</p>
        </Show>

        <div class={layerList} ref={(el) => (listEl = el)}>
          <For each={items()}>
            {(layer, index) => {
              return <LayerItem layer={layer} index={index()} isLast={index() === items().length - 1} />;
            }}
          </For>
          <CanvasBackgroundItem />
        </div>
      </div>
    </SectionItem>
  );
};

export default LayerList;

import { css } from '@acab/ecsstatic';
import { CleanupFn } from '@atlaskit/pragmatic-drag-and-drop/dist/types/internal-types';
import { dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { Component, For, onCleanup, onMount, Show } from 'solid-js';
import LayerListButtonsRow from '~/components/section/editor/layer/row/LayerListButtonsRow';
import LayerListPropsRow from '~/components/section/editor/layer/row/LayerListPropsRow';
import SectionItem from '~/components/section/SectionItem';
import { layerIds, project, selectedLayerIds } from '~/engine';
import { reorderLayer } from '~/features/layer';
import { ensureDropLine, getDropCandidates, getDropIndex, hideDropLine, updateDropLine } from '~/utils/dndUtils';
import { sectionPinnedArea, sectionScrollArea } from '../../SectionStyles';
import LayerItem from './LayerItem';

const layerList = css`
  display: flex;
  flex-direction: column;
  width: 100%;
  position: relative;
`;

const selectionInfo = css`
  font-family: ZFB03B;
  width: 100%;
  text-align: end;
  margin-top: 6px;
`;

const LayerList: Component = () => {
  let listEl: HTMLDivElement | undefined;
  let dropLineEl: HTMLDivElement | null = null;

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
        const fromIndex = project.layers.list.findIndex((layer) => layer.id === data.id);
        if (fromIndex < 0) return;
        const toIndex = getDropIndexForLayer(data.id, location.current.input.clientY);
        if (toIndex < 0 || toIndex === fromIndex) return;
        reorderLayer(fromIndex, toIndex);
        hideDropLine(dropLineEl);
      },
      onDrag: ({ source, location }) => {
        const data = source.data as { type?: string; id?: string };
        if (data?.type !== 'layer' || !data.id || !listEl) return;
        const fromIndex = project.layers.list.findIndex((layer) => layer.id === data.id);
        if (fromIndex < 0) return;
        const candidates = getDropCandidates(listEl, '[data-layer-id]', data.id, (el) => el.dataset.layerId);
        const toIndex = getDropIndex(candidates, location.current.input.clientY);
        if (toIndex < 0 || toIndex === fromIndex) {
          hideDropLine(dropLineEl);
          return;
        }
        dropLineEl = ensureDropLine(listEl, dropLineEl);
        updateDropLine(dropLineEl, listEl, candidates, toIndex, 0);
      },
      onDragLeave: () => {
        hideDropLine(dropLineEl);
      },
    });
  });

  onCleanup(() => cleanup?.());

  return (
    <SectionItem id='editor.layers' title='layers.' sizing='fill' scrollable={false} minHeight={160}>
      <div class={sectionPinnedArea}>
        <LayerListButtonsRow />
        <LayerListPropsRow />

        <Show when={selectedLayerIds().size > 0}>
          <p class={selectionInfo}>{selectedLayerIds().size} layers selected.</p>
        </Show>
      </div>

      <div class={sectionScrollArea}>
        <div class={layerList} ref={(el) => (listEl = el)}>
          <For each={layerIds()}>{(id, index) => <LayerItem layerId={id} index={index()} />}</For>
        </div>
      </div>
    </SectionItem>
  );
};

export default LayerList;

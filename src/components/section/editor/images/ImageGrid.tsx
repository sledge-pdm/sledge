import { type ImageItem } from '@sledge-pdm/engine';
import { color } from '@sledge-pdm/ui';
import { Component, For } from 'solid-js';
import { isBusy } from '~/features/busy';
import { buildImageContextMenu, selectImage, useImageBlobUrl } from '~/features/images';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { flexCol, flexRow } from '~/styles/styles';
import { showContextMenu } from '~/utils/contextMenu';

const Item: Component<{ item: ImageItem }> = (props) => {
  const imageSrc = useImageBlobUrl(() => props.item.id);

  return (
    <div
      class={flexCol}
      style={{
        width: 'fit-content',
        overflow: 'visible',
        'box-sizing': 'border-box',
        cursor: 'pointer',
        margin: '-1px',
        border: projectStore.images.selectedId === props.item.id ? `1px solid ${color.active}` : `1px solid ${color.border}`,
        opacity: props.item.visible ? 1 : 0.5,
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (isBusy()) return;
        showContextMenu(buildImageContextMenu(props.item), e);
      }}
    >
      <div
        class={flexRow}
        style={{
          'align-items': 'center',
          gap: '8px',
        }}
      >
        <img
          class={'ignore-image-select'}
          src={imageSrc()}
          width={40}
          height={40}
          alt={props.item.name}
          title={props.item.name}
          style={{ 'object-fit': 'cover' }}
          onError={(e) => {
            e.currentTarget.style.opacity = '0.5';
            e.currentTarget.alt = 'missing';
          }}
          onClick={() => {
            if (projectStore.images.selectedId === props.item.id) {
              selectImage(undefined);
            } else {
              selectImage(props.item.id);
            }
          }}
        />
      </div>
    </div>
  );
};

const ImageGrid: Component = () => {
  return (
    <div class={flexRow} style={{ 'flex-wrap': 'wrap', gap: '8px' }}>
      <For each={projectStore.images.items}>{(item) => <Item item={item} />}</For>
    </div>
  );
};

export default ImageGrid;

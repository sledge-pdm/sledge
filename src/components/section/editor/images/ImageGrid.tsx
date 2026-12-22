import { color } from '@sledge-pdm/ui';
import { Component, createMemo, For, Show } from 'solid-js';
import { imageIds, imagesRev, project, selectedImageId } from '~/engine';
import { isBusy } from '~/features/busy';
import { buildImageContextMenu, selectImage, useImageBlobUrl } from '~/features/images';
import { flexCol, flexRow } from '~/styles/styles';
import { showContextMenu } from '~/utils/contextMenu';

const Item: Component<{ imageId: string }> = (props) => {
  const item = createMemo(() => {
    imagesRev();
    return project.images.get(props.imageId);
  });
  const imageSrc = useImageBlobUrl(() => props.imageId);
  const isSelected = () => selectedImageId() === props.imageId;

  return (
    <Show when={item()}>
      {(current) => (
        <div
          class={flexCol}
          style={{
            width: 'fit-content',
            overflow: 'visible',
            'box-sizing': 'border-box',
            cursor: 'pointer',
            margin: '-1px',
            border: isSelected() ? `1px solid ${color.active}` : `1px solid ${color.border}`,
            opacity: current().visible ? 1 : 0.5,
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (isBusy()) return;
            showContextMenu(buildImageContextMenu(current()), e);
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
              src={imageSrc()}
              width={40}
              height={40}
              alt={current().name}
              title={current().name}
              style={{ 'object-fit': 'cover' }}
              onError={(e) => {
                e.currentTarget.style.opacity = '0.5';
                e.currentTarget.alt = 'missing';
              }}
              onClick={() => {
                if (isSelected()) {
                  selectImage(undefined);
                } else {
                  selectImage(props.imageId);
                }
              }}
            />
          </div>
        </div>
      )}
    </Show>
  );
};

const ImageGrid: Component = () => {
  return (
    <div class={flexRow} style={{ 'flex-wrap': 'wrap', gap: '8px' }}>
      <For each={imageIds()}>{(id) => <Item imageId={id} />}</For>
    </div>
  );
};

export default ImageGrid;

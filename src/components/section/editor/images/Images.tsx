import { css } from '@acab/ecsstatic';
import { type ImageItem } from '@sledge-pdm/engine';
import { Checkbox, Nothing } from '@sledge-pdm/ui';
import { Component, createMemo, JSX, Show } from 'solid-js';
import ImageGrid from '~/components/section/editor/images/ImageGrid';
import SectionItem from '~/components/section/SectionItem';
import { sectionContent } from '~/components/section/SectionStyles';
import { imageIds, selectedImageId } from '~/engine';
import { getImageItem, importImagesFromDialog, removeImage } from '~/features/images';
import { interactStore, setInteractStore } from '~/stores/EditorStores';
import { core } from '~/utils/platform';

const gridContainer = css`
  max-height: 112px;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 2px;

  &::-webkit-scrollbar {
    width: 4px;
    background-color: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background-color: var(--color-border-secondary);
  }

  &::-webkit-scrollbar-thumb:hover {
    background-color: var(--color-border);
  }
`;

const optionsContainer = css`
  display: flex;
  flex-direction: column;
  margin-top: 8px;
  gap: 8px;
`;
const infoContainer = css`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const Images: Component = () => {
  const selectedItem = createMemo<ImageItem | undefined>(() => {
    const id = selectedImageId();
    return id ? getImageItem(id) : undefined;
  });

  return (
    <SectionItem
      id='editor.images'
      title='images.'
      sizing='fixed'
      expandable
      defaultExpanded={false}
      subHeaderIcons={[
        {
          src: '/assets/icons/misc/add.png',
          onClick: async () => {
            if (!core.isTauri()) {
              alert('adding image is not supported in browser');
              return;
            }
            await importImagesFromDialog();
          },
        },
        {
          src: '/assets/icons/misc/minus.png',
          onClick: async () => {
            const id = selectedItem()?.id;
            if (id) removeImage(id);
          },
          disabled: selectedItem() === undefined,
        },
      ]}
    >
      <div class={sectionContent}>
        <Show when={imageIds().length > 0} fallback={<Nothing>no images.</Nothing>}>
          <div class={gridContainer}>
            <ImageGrid />
          </div>
          <Show when={selectedImageId() !== undefined}>
            <div class={optionsContainer}>
              <Checkbox
                checked={interactStore.imagePreserveAspectRatio}
                label='preserve ratio.'
                labelMode='right'
                onChange={(checked) => setInteractStore('imagePreserveAspectRatio', checked)}
              />
              <div class={infoContainer}>
                <InfoRow label='image size'>
                  {selectedItem()?.base.width}, {selectedItem()?.base.height}
                </InfoRow>
                <InfoRow label='offset'>
                  {selectedItem()?.transform.x.toFixed(2)}, {selectedItem()?.transform.y.toFixed(2)}
                </InfoRow>
                <InfoRow label='scale'>
                  {selectedItem()?.transform.scaleX.toFixed(2)}, {selectedItem()?.transform.scaleY.toFixed(2)}
                </InfoRow>
                <InfoRow label='rotation'>{selectedItem()?.transform.rotation.toFixed(1)}</InfoRow>
              </div>
            </div>
          </Show>
        </Show>
      </div>
    </SectionItem>
  );
};

const rowRoot = css`
  display: flex;
  flex-direction: row;
`;
const infoRowLabel = css`
  font-family: ZFB03;
  color: var(--color-muted);
  width: 80px;
`;

const infoRowValue = css`
  font-family: ZFB03;
  color: var(--color-muted);
  flex-grow: 1;
`;

interface InfoRowProps {
  label: string;
  children: JSX.Element | JSX.ArrayElement;
}
const InfoRow: Component<InfoRowProps> = (props) => {
  return (
    <div class={rowRoot}>
      <p class={infoRowLabel}>{props.label}</p>
      <p class={infoRowValue}>{props.children}</p>
    </div>
  );
};

export default Images;

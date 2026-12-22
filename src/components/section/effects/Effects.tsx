import { css } from '@acab/ecsstatic';
import { Dropdown, DropdownOption } from '@sledge-pdm/ui';
import { Accessor, Component, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import LayerPreview from '~/components/global/LayerPreview';
import BrightnessContrast from '~/components/section/effects/items/BrightnessContrast';
import Dithering from '~/components/section/effects/items/Dithering';
import GaussianBlur from '~/components/section/effects/items/GaussianBlur';
import GrayScale from '~/components/section/effects/items/GrayScale';
import Invert from '~/components/section/effects/items/Invert';
import Posterize from '~/components/section/effects/items/Posterize';
import { clearEffectPreview } from '~/features/effect/Effects';
import { activeLayer, allLayers, findLayerById } from '~/features/layer';

const effectsContainer = css`
  display: flex;
  flex-direction: column;
  width: 100%;
  overflow: hidden;
  height: auto;
`;

const previewContainer = css`
  display: flex;
  flex-direction: column;
  align-self: center;
  width: fit-content;
  height: fit-content;
  margin-bottom: 8px;
`;

const applyToText = css`
  white-space: nowrap;
`;

const layerSelectContainer = css`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 8px;
`;

export interface EffectSectionProps {
  selectedLayerId: Accessor<string>;
}

const Effects: Component = () => {
  const [selectedLayerId, setSelectedLayerId] = createSignal(activeLayer()?.id ?? '');
  const selectedLayer = () => findLayerById(selectedLayerId()) ?? allLayers()[0];
  createEffect(() => {
    const id = selectedLayerId();
    if (!findLayerById(id)) {
      const fallback = activeLayer()?.id ?? allLayers()[0]?.id ?? '';
      if (fallback !== id) {
        clearEffectPreview();
        setSelectedLayerId(fallback);
      }
    }
  });
  onCleanup(() => {
    clearEffectPreview();
  });
  const layersOption = createMemo<DropdownOption<string>[]>(() => {
    return allLayers().map((l) => {
      return {
        label: l.name,
        value: l.id,
      };
    });
  });

  return (
    <>
      <div class={effectsContainer}>
        <div class={previewContainer}>
          <LayerPreview
            layerId={selectedLayer()?.id}
            onClick={() => {}}
            withBorder
            sizingMode='width-based'
            referenceSize={250}
            maxHeight={160}
            fitMode='contain'
          />
        </div>
        <div class={layerSelectContainer}>
          <p class={applyToText}>apply to</p>
          <Dropdown
            options={layersOption()}
            value={selectedLayerId()}
            onChange={(v) => {
              clearEffectPreview();
              setSelectedLayerId(v);
            }}
            fullWidth={false}
          />
        </div>
      </div>

      <BrightnessContrast selectedLayerId={selectedLayerId} />
      <Dithering selectedLayerId={selectedLayerId} />
      <GaussianBlur selectedLayerId={selectedLayerId} />
      <GrayScale selectedLayerId={selectedLayerId} />
      <Invert selectedLayerId={selectedLayerId} />
      <Posterize selectedLayerId={selectedLayerId} />
    </>
  );
};

export default Effects;

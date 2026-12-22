import { MAX_GAUSSIAN_BLUR_RADIUS } from '@sledge-pdm/engine';
import { Dropdown, DropdownOption, Slider } from '@sledge-pdm/ui';
import { Component } from 'solid-js';
import { createStore } from 'solid-js/store';
import { EffectItem } from '~/components/section/effects/EffectItem';
import { EffectSectionProps } from '~/components/section/effects/Effects';
import { EffectControl } from '~/components/section/effects/items/common/EffectControl';
import { applyEffect, previewEffect } from '~/features/effect/Effects';

type AlphaMode = 'skip' | 'blur';

const alphaModeOptions: DropdownOption<AlphaMode>[] = [
  { label: 'skip', value: 'skip' },
  { label: 'blur', value: 'blur' },
];

const GaussianBlur: Component<EffectSectionProps> = (props) => {
  const [options, setOptions] = createStore<{
    radius: number;
    alphaMode: AlphaMode;
  }>({
    radius: 4,
    alphaMode: 'skip',
  });

  return (
    <EffectItem
      title='gaussian blur.'
      onApply={() => {
        applyEffect(props.selectedLayerId(), 'gaussian blur', {
          kind: 'gaussianBlur',
          radius: options.radius,
          alphaMode: options.alphaMode,
        });
      }}
    >
      <EffectControl label='radius.'>
        <Slider
          labelMode='left'
          labelWidth={56}
          value={options.radius}
          min={0}
          max={MAX_GAUSSIAN_BLUR_RADIUS}
          wheelSpin={true}
          wheelStep={1}
          allowFloat={false}
          dblClickResetValue={4}
          onChange={(value) => {
            setOptions('radius', value);
            previewEffect(props.selectedLayerId(), {
              kind: 'gaussianBlur',
              radius: value,
              alphaMode: options.alphaMode,
            });
          }}
        />
      </EffectControl>

      <EffectControl label='alpha mode.'>
        <Dropdown
          options={alphaModeOptions}
          value={options.alphaMode}
          onChange={(value) => {
            setOptions('alphaMode', value);
            previewEffect(props.selectedLayerId(), {
              kind: 'gaussianBlur',
              radius: options.radius,
              alphaMode: value,
            });
          }}
        />
      </EffectControl>
    </EffectItem>
  );
};

export default GaussianBlur;

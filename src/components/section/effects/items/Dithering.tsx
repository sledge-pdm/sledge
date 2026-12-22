import { Dropdown, DropdownOption, Slider } from '@sledge-pdm/ui';
import { Component } from 'solid-js';
import { createStore } from 'solid-js/store';
import { EffectItem } from '~/components/section/effects/EffectItem';
import { EffectSectionProps } from '~/components/section/effects/Effects';
import { EffectControl } from '~/components/section/effects/items/common/EffectControl';
import { applyEffect, previewEffect } from '~/features/effect/Effects';

type Mode = 'ordered' | 'random';

const modeOptions: DropdownOption<Mode>[] = [
  { label: 'ordered', value: 'ordered' },
  { label: 'random', value: 'random' },
];

const Dithering: Component<EffectSectionProps> = (props) => {
  const [options, setOptions] = createStore<{
    mode: Mode;
    levels: number;
    strength: number;
  }>({
    mode: 'ordered',
    levels: 4,
    strength: 1,
  });

  return (
    <EffectItem
      title='dithering.'
      onApply={() => {
        applyEffect(props.selectedLayerId(), 'dithering', {
          kind: 'dithering',
          mode: options.mode,
          levels: options.levels,
          strength: options.strength,
        });
      }}
    >
      <EffectControl label='mode.'>
        <Dropdown
          options={modeOptions}
          value={options.mode}
          onChange={(value) => {
            setOptions('mode', value);
            previewEffect(props.selectedLayerId(), {
              kind: 'dithering',
              mode: value,
              levels: options.levels,
              strength: options.strength,
            });
          }}
        />
      </EffectControl>

      <EffectControl label='levels.'>
        <Slider
          labelMode='left'
          labelWidth={56}
          value={options.levels}
          min={2}
          max={32}
          wheelSpin={true}
          allowFloat={false}
          dblClickResetValue={4}
          onChange={(value) => {
            setOptions('levels', value);
            previewEffect(props.selectedLayerId(), {
              kind: 'dithering',
              mode: options.mode,
              levels: value,
              strength: options.strength,
            });
          }}
        />
      </EffectControl>

      <EffectControl label='strength.'>
        <Slider
          labelMode='left'
          labelWidth={56}
          value={options.strength}
          min={0}
          max={1}
          wheelSpin={true}
          wheelStep={0.05}
          allowFloat={true}
          floatSignificantDigits={2}
          dblClickResetValue={1}
          onChange={(value) => {
            setOptions('strength', value);
            previewEffect(props.selectedLayerId(), {
              kind: 'dithering',
              mode: options.mode,
              levels: options.levels,
              strength: value,
            });
          }}
        />
      </EffectControl>
    </EffectItem>
  );
};

export default Dithering;

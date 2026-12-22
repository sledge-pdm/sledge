import { Slider } from '@sledge-pdm/ui';
import { Component } from 'solid-js';
import { createStore } from 'solid-js/store';
import { EffectItem } from '~/components/section/effects/EffectItem';
import { EffectSectionProps } from '~/components/section/effects/Effects';
import { EffectControl } from '~/components/section/effects/items/common/EffectControl';
import { applyEffect, previewEffect } from '~/features/effect/Effects';

const Posterize: Component<EffectSectionProps> = (props) => {
  const [options, setOptions] = createStore<{
    levels: number;
  }>({
    levels: 8,
  });

  return (
    <EffectItem
      title='posterize.'
      onApply={() => {
        applyEffect(props.selectedLayerId(), 'posterize', { kind: 'posterize', levels: options.levels });
      }}
    >
      <EffectControl label='levels.'>
        <Slider
          labelMode='left'
          labelWidth={56}
          value={options.levels}
          min={1}
          max={32}
          wheelSpin={true}
          allowFloat={false}
          dblClickResetValue={8}
          onChange={(value) => {
            setOptions('levels', value);
            previewEffect(props.selectedLayerId(), { kind: 'posterize', levels: value });
          }}
        />
      </EffectControl>
    </EffectItem>
  );
};

export default Posterize;

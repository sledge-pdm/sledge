import { Component } from 'solid-js';
import { EffectItem } from '~/components/section/effects/EffectItem';
import { EffectSectionProps } from '~/components/section/effects/Effects';
import { applyEffect } from '~/features/effect/Effects';

const GrayScale: Component<EffectSectionProps> = (props) => {
  return (
    <EffectItem
      title='grayscale.'
      onApply={() => {
        applyEffect(props.selectedLayerId(), 'grayscale', { kind: 'grayscale', standard: 'bt709' });
      }}
    ></EffectItem>
  );
};

export default GrayScale;

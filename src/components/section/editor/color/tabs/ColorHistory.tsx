import { css } from '@acab/ecsstatic';
import { ColorBox } from '@sledge-pdm/ui';
import { Component, For } from 'solid-js';
import { commitColorChange, currentColor, getColorHistory } from '~/features/color';

const container = css`
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  position: relative;
  gap: 1px;
  margin-bottom: 12px;
`;

const ColorHistory: Component = () => {
  return (
    <div class={container}>
      <For each={getColorHistory()}>
        {(item) => (
          <ColorBox
            color={item}
            sizePx={15}
            onClick={(color) => {
              commitColorChange(color, {
                replaceSameColor: true,
              });
            }}
            enableUsingSelection={true}
            currentColor={currentColor}
          />
        )}
      </For>
    </div>
  );
};

export default ColorHistory;

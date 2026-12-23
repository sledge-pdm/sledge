import { css } from '@acab/ecsstatic';
import { color, ColorBox } from '@sledge-pdm/ui';
import { Component } from 'solid-js';
import { getPaletteColor, PaletteType, selectPalette } from '~/features/color';
import { colorStore } from '~/stores/EditorStores';

export const container = css`
  display: flex;
  flex-direction: row;
`;

export const label = css`
  width: 8px;
  color: var(--color-on-background-secondary);
`;
export const labelActive = css`
  width: 8px;
  color: var(--color-active);
`;

interface PaletteProps {
  index: number;
  paletteType: PaletteType;
}

const Palette: Component<PaletteProps> = (props) => {
  const isSelected = () => colorStore.currentPalette === props.paletteType;

  return (
    <div class={container}>
      <p class={isSelected() ? labelActive : label}>{props.index}</p>
      <ColorBox
        color={getPaletteColor(props.paletteType)}
        sizePx={34}
        onClick={() => selectPalette(props.paletteType)}
        enableUsingSelection={isSelected()}
        currentColor={() => (isSelected() ? getPaletteColor(props.paletteType) : undefined)}
        forceSelectionColor={isSelected() ? color.active : undefined}
      />
    </div>
  );
};

export default Palette;

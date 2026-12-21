import { RGBAToHex } from '@sledge-pdm/engine';
import { color, ColorBox, Dropdown, spacing, text } from '@sledge-pdm/ui';
import { Component, createEffect, createMemo, createSignal } from 'solid-js';
import { backgroundModeToRgba, rgbaToBackgroundMode, setCanvasBackground, type BackgroundMode } from '~/features/layer';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { flexRow } from '~/styles/styles';

const backgroundModeOptions = [
  { value: 'transparent' as BackgroundMode, label: 'Transparent' },
  { value: 'white' as BackgroundMode, label: 'White' },
  { value: 'black' as BackgroundMode, label: 'Black' },
  { value: 'custom' as BackgroundMode, label: 'Custom' },
];

const CanvasBackgroundItem: Component = () => {
  let colorInput: HTMLInputElement | undefined;
  const background = () => projectStore.canvas.background;
  const mode = createMemo<BackgroundMode>(() => rgbaToBackgroundMode(background()));
  const [customColor, setCustomColor] = createSignal('#FFFFFF');

  createEffect(() => {
    const bg = background();
    if (rgbaToBackgroundMode(bg) === 'custom') {
      setCustomColor(`#${RGBAToHex(bg, { excludeAlpha: true })}`);
    }
  });

  const handleModeChange = (newMode: BackgroundMode) => {
    setCanvasBackground(backgroundModeToRgba(newMode, customColor()));
  };

  const handleCustomColorInputChange = (e: Event) => {
    const target = e.target as HTMLInputElement;
    const hex = target.value;
    setCustomColor(hex);
    setCanvasBackground(backgroundModeToRgba('custom', hex));
  };

  return (
    <div
      class={flexRow}
      style={{
        padding: `${spacing.xs} ${spacing.sm} ${spacing.xs} ${spacing.md}`,
        'background-color': color.surface,
        border: `1px solid ${color.borderSecondary}`,
        'align-items': 'center',
      }}
    >
      <p
        style={{
          'flex-grow': 1,
          width: '100%',
          'font-size': text.sm,
          color: color.onBackground,
          height: 'fit-content',
          'white-space': 'nowrap',
        }}
      >
        Background
      </p>

      <div class={flexRow}>
        <Dropdown noBackground value={mode()} options={backgroundModeOptions} onChange={handleModeChange} wheelSpin={true} />
      </div>

      {mode() === 'custom' && (
        <div class={flexRow} style={{ 'margin-left': '8px' }}>
          <ColorBox color={customColor()} currentColor={undefined} onClick={() => colorInput?.click()} sizePx={14} />
          <input
            ref={(ref) => (colorInput = ref)}
            type='color'
            value={customColor()}
            onChange={handleCustomColorInputChange}
            style={{
              visibility: 'collapse',
              width: '0px',
              height: '0px',
              border: 'none',
              cursor: 'pointer',
            }}
          />
        </div>
      )}
    </div>
  );
};

export default CanvasBackgroundItem;

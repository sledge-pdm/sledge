import { css } from '@acab/ecsstatic';
import { color, ColorBox, Dialog, Icon, RadioButton, Slider } from '@sledge-pdm/ui';
import { Component, createEffect, createMemo, Show } from 'solid-js';
import { SelectionModeSelector } from '~/components/section/editor/tool/config/common/SelectionModeSelector';
import { isBusy } from '~/features/busy';
import {
  applyColorSelection,
  cancelColorSelectionPipette,
  closeColorSelectionDialog,
  colorSelectionStore,
  setColorSelectionMode,
  setColorSelectionTarget,
  setColorSelectionThreshold,
  startColorSelectionPipette,
} from '~/features/selection/color_selection';
import { flexCol } from '~/styles/styles';

const contentRoot = css`
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 248px;
  padding: 12px;
`;

const row = css`
  display: flex;
  flex-direction: row;
  align-items: start;
  gap: 8px;
`;

const label = css`
  width: 72px;
  color: var(--color-muted);
  flex-shrink: 0;
`;

const targetText = css`
  min-width: 48px;
  color: var(--color-on-background);
  text-transform: lowercase;
`;

const iconButton = css`
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px;
  border: 1px solid var(--color-border);
  background-color: transparent;

  &:hover {
    border-color: var(--color-active);
  }
`;

const sliderContainer = css`
  width: 100%;
`;

const actions = css`
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
`;

const applyButton = css`
  padding: 4px 10px;
  border: 1px solid var(--color-border);
  background-color: transparent;

  &:hover:enabled {
    border-color: var(--color-active);
    color: var(--color-active);
  }

  &:disabled {
    opacity: 0.5;
  }
`;

const helperText = css`
  color: var(--color-active);
  opacity: 0.75;
  min-height: 2em;
`;

const ColorSelectionDialog: Component = () => {
  const initialPosition = createMemo(() => ({
    x: Math.max(24, window.innerWidth - 296),
    y: 72,
  }));

  const isCanvasTarget = createMemo(() => colorSelectionStore.target === 'canvas');
  const targetTextValue = createMemo(() => (isCanvasTarget() ? 'canvas.' : 'layer.'));

  // この Dialog は Portal で body 直下へ出るため、エディターにかかる modal の inert が届かない。
  // タイトルバー（移動と閉じる）は害がないので残し、操作部分だけを落とす。
  let contentRef: HTMLDivElement | undefined;
  createEffect(() => {
    if (!contentRef) return;
    if (isBusy()) contentRef.setAttribute('inert', '');
    else contentRef.removeAttribute('inert');
  });

  return (
    <Dialog title='Color Selection.' onClose={closeColorSelectionDialog} initialPosition={initialPosition()}>
      <div class={contentRoot} ref={(el) => (contentRef = el)}>
        <div class={row}>
          <p class={label}>color.</p>
          <ColorBox color={colorSelectionStore.targetColor} sizePx={24} forceSelectionColor={color.onBackground} />
          <button
            type='button'
            class={iconButton}
            title='Sample target color with pipette'
            aria-label='Sample target color with pipette'
            onClick={() => {
              if (colorSelectionStore.isPipetteActive) {
                cancelColorSelectionPipette();
                return;
              }
              startColorSelectionPipette();
            }}
          >
            <Icon
              src='/assets/icons/tools/pipette.png'
              base={8}
              scale={2}
              color={colorSelectionStore.isPipetteActive ? color.active : color.onBackground}
              hoverColor={color.active}
            />
          </button>
        </div>

        <div class={row}>
          <p class={label}>target.</p>
          <div class={flexCol} style={{ gap: '8px' }}>
            <RadioButton
              name='color-selection-target'
              label='canvas'
              labelMode='right'
              checked={isCanvasTarget()}
              onChange={() => setColorSelectionTarget('canvas')}
            />
            <RadioButton
              name='color-selection-target'
              label='layer'
              labelMode='right'
              checked={!isCanvasTarget()}
              onChange={() => setColorSelectionTarget('layer')}
            />
          </div>
        </div>

        <div class={row}>
          <p class={label}>tolerance.</p>
          <div class={sliderContainer}>
            <Slider labelMode='left' labelWidth={40} min={0} max={255} value={colorSelectionStore.threshold} onChange={setColorSelectionThreshold} />
          </div>
        </div>
        <Show when={colorSelectionStore.isPipetteActive}>
          <p class={helperText}>click canvas to sample color with pipette. shift+click keeps pipette active.</p>
        </Show>
        <div class={actions}>
          <SelectionModeSelector
            value={colorSelectionStore.mode}
            onSelectMode={(mode) => {
              if (mode !== 'move') setColorSelectionMode(mode);
            }}
            modes={['replace', 'add', 'subtract']}
          />
          <button type='button' class={applyButton} onClick={applyColorSelection} disabled={colorSelectionStore.isPipetteActive}>
            apply
          </button>
        </div>
      </div>
    </Dialog>
  );
};

export default ColorSelectionDialog;

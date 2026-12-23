import { css } from '@acab/ecsstatic';
import { hexWithSharpToRGBA, isTransparent, rgbaEqual, RGBAToHex, type RGBA } from '@sledge-pdm/engine';
import { Button, clsx, color, ColorBox, Dropdown, Icon } from '@sledge-pdm/ui';
import { Component, createEffect, createMemo, createSignal, For } from 'solid-js';
import SectionItem from '~/components/section/SectionItem';
import { Consts } from '~/Consts';
import { canvasBackground, canvasSize, project } from '~/engine';
import {
  canvasSizePresets,
  canvasSizePresetsDropdownOptions,
  centeringCanvas,
  changeCanvasSize,
  fitCanvasInVisibleArea,
  setRotation,
} from '~/features/canvas';
import { setCanvasBackground } from '~/features/layer';
import { logSystemInfo } from '~/features/log/service';
import { selectionManager } from '~/features/selection/SelectionManager';
import { interactStore, setInteractStore } from '~/stores/EditorStores';
import { sectionContent, sectionSubCaption } from '../SectionStyles';

const CANVAS_BACKGROUND_PRESETS: readonly { label: string; color: RGBA }[] = [
  { label: 'transparent', color: [0, 0, 0, 0] },
  { label: 'white', color: [255, 255, 255, 255] },
  { label: 'gray', color: [128, 128, 128, 255] },
  { label: 'black', color: [0, 0, 0, 255] },
];

const matchesCanvasBackground = (target: RGBA, current: RGBA): boolean => {
  if (isTransparent(target) && isTransparent(current)) return true;
  return !isTransparent(target) && !isTransparent(current) && rgbaEqual(target, current);
};

const canvasContentStyle = css`
  gap: 8px;
  padding-left: 12px;
`;

const frameModeButtonContainerStyle = css`
  display: flex;
  flex-direction: row;
  margin-left: auto;
  gap: 8px;
  align-items: center;
  cursor: pointer;
`;

const presetRowStyle = css`
  display: flex;
  align-items: center;
  margin-bottom: 2px;
  margin-left: 4px;
`;

const presetDropdownContainer = css`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const presetLabel = css`
  font-family: ZFB03;
  margin-right: 8px;
  color: var(--color-muted);
`;

const canvasSizeFormStyle = css`
  display: flex;
  align-items: flex-end;
  gap: var(--spacing-sm);
  margin-left: 4px;
`;

const canvasSizeTimesStyle = css`
  font-size: var(--text-xl);
  margin-bottom: var(--spacing-xs);
`;

const canvasSizeLabelStyle = css`
  font-family: ZFB03;
  font-size: var(--text-sm);
  color: var(--color-muted);
  margin-bottom: 1px;
  margin-left: 3px;
`;

const canvasSizeInputStyle = css`
  font-size: var(--text-xl);
  width: 64px;
`;

const canvasSizeButtonStyle = css`
  margin: var(--spacing-xs) 0;
  margin-left: auto;
`;

const backgroundContainer = css`
  display: flex;
  flex-direction: column;
  margin-top: 8px;
`;
const backgroundOptionsContainer = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
  margin-left: 6px;
`;
const backgroundCustomContainer = css`
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  margin-left: auto;
`;
const hiddenColorInput = css`
  position: absolute;
  width: 0;
  height: 0;
  opacity: 0;
  pointer-events: none;
  border: none;
  padding: 0;
`;
const backgroundCustomInput = css`
  font-family: ZFB09;
  font-size: 8px;
  letter-spacing: 1px;
  text-transform: uppercase;
  width: 60px;
  padding: 1px 2px;
  border-bottom: 1px solid var(--color-border);
  color: var(--color-on-background);

  &:focus {
    opacity: 1;
    border-bottom-color: var(--color-active);
  }
`;
const backgroundCustomInputInactive = css`
  opacity: 0.6;
`;

const actionsContainer = css`
  display: flex;
  flex-direction: column;
  width: 100%;
  margin-top: 8px;
  align-items: end;
`;

const adjustZoomButtonStyle = css`
  margin-top: 8px;
`;

const CanvasSettings: Component = () => {
  let widthInputRef: HTMLInputElement;
  let heightInputRef: HTMLInputElement;
  let customColorInputRef: HTMLInputElement | undefined;

  const [customHex, setCustomHex] = createSignal('#FFFFFF');
  const [hexInputDraft, setHexInputDraft] = createSignal('#FFFFFF');

  const isCustomBackground = createMemo(() => !CANVAS_BACKGROUND_PRESETS.some((preset) => matchesCanvasBackground(preset.color, canvasBackground())));

  createEffect(() => {
    const bg = canvasBackground();
    if (!CANVAS_BACKGROUND_PRESETS.some((preset) => matchesCanvasBackground(preset.color, bg))) {
      const hex = RGBAToHex(bg, { excludeAlpha: true, withSharp: true }).toUpperCase();
      setCustomHex(hex);
      setHexInputDraft(hex);
    }
  });

  const applyCustomHex = (rawValue: string): boolean => {
    const normalized = rawValue.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
      setHexInputDraft(customHex());
      return false;
    }
    const hex = `#${normalized.toUpperCase()}`;
    setCustomHex(hex);
    setHexInputDraft(hex);
    setCanvasBackground(hexWithSharpToRGBA(hex));
    return true;
  };

  const submitSizeChange = () => {
    const width = Number(widthInputRef.value);
    const height = Number(heightInputRef.value);
    const newSize = { width, height };

    const result = changeCanvasSize(newSize, {
      register: true,
    });
    if (result) fitCanvasInVisibleArea();
  };

  const [isChangable, setIsChangable] = createSignal(false);
  const [sizePreset, setSizePreset] = createSignal<string>('undefined');

  createEffect(() => {
    const size = canvasSize();

    logSystemInfo('CanvasSettings: canvas changed', { label: 'CanvasSettings', details: [size], debugOnly: true });
    updateButtonState();
    updateCurrentPreset();
  });

  const updateButtonState = () => {
    if (!widthInputRef || !heightInputRef) {
      setIsChangable(false);
      return;
    }
    const size = project.canvas.size;
    const changable = Number(widthInputRef.value) !== size.width || Number(heightInputRef.value) !== size.height;
    setIsChangable(changable);
  };

  const updateCurrentPreset = () => {
    const size = project.canvas.size;
    const cw = widthInputRef ? Number(widthInputRef.value) : size.width;
    const ch = heightInputRef ? Number(heightInputRef.value) : size.height;
    const matchedPreset = Object.entries(canvasSizePresets).find(([, c]) => c?.width === cw && c?.height === ch);

    if (matchedPreset) {
      const [, canvas] = matchedPreset;
      setSizePreset(JSON.stringify(canvas));
    } else {
      setSizePreset('undefined'); // custom
    }
  };

  const handlePresetChange = (value: string) => {
    if (value === 'undefined') {
      const canvas = project.canvas.size;
      widthInputRef.value = canvas.width.toString();
      heightInputRef.value = canvas.height.toString();
      setSizePreset('undefined');
    } else {
      const canvas = JSON.parse(value);
      if (canvas) {
        widthInputRef.value = canvas.width.toString();
        heightInputRef.value = canvas.height.toString();
        setSizePreset(JSON.stringify(canvas));
      }
    }
    updateButtonState();
  };

  createEffect(() => {
    const rotation = interactStore.rotation;
    if (interactStore.isCanvasSizeFrameMode && rotation !== 0) {
      setRotation(0);
    }
  });

  return (
    <SectionItem id='project.canvas' title='canvas.' sizing='fixed'>
      <div class={clsx(sectionContent, canvasContentStyle)}>
        <p class={sectionSubCaption}>size.</p>
        <div class={presetRowStyle}>
          <div class={presetDropdownContainer}>
            <p class={presetLabel}>preset</p>
            <Dropdown options={canvasSizePresetsDropdownOptions} value={sizePreset} onChange={handlePresetChange} wheelSpin={true} />
          </div>
          <div
            class={frameModeButtonContainerStyle}
            onClick={async () => {
              setInteractStore('isCanvasSizeFrameMode', (v) => !v);
              if (interactStore.isCanvasSizeFrameMode) {
                setInteractStore('horizontalFlipped', false);
                setInteractStore('verticalFlipped', false);
                fitCanvasInVisibleArea();
                selectionManager.clearAll();
              }
            }}
          >
            <Icon
              src={'/assets/icons/misc/frame_resize_12.png'}
              base={12}
              scale={1}
              color={interactStore.isCanvasSizeFrameMode ? color.error : undefined}
              hoverColor={interactStore.isCanvasSizeFrameMode ? color.error : color.enabled}
            />
          </div>
        </div>
        <div class={canvasSizeFormStyle}>
          <div>
            <p class={canvasSizeLabelStyle}>width</p>
            <input
              ref={(el) => (widthInputRef = el)}
              class={canvasSizeInputStyle}
              type='number'
              name='width'
              value={canvasSize().width}
              min={Consts.minCanvasWidth}
              max={Consts.maxCanvasWidth}
              onInput={() => {
                updateButtonState();
                updateCurrentPreset();
              }}
              required
            />
          </div>

          <p class={canvasSizeTimesStyle}>x</p>

          <div>
            <p class={canvasSizeLabelStyle}>height</p>
            <input
              ref={(el) => (heightInputRef = el)}
              class={canvasSizeInputStyle}
              type='number'
              name='height'
              value={canvasSize().height}
              min={Consts.minCanvasHeight}
              max={Consts.maxCanvasHeight}
              onInput={() => {
                updateButtonState();
                updateCurrentPreset();
              }}
              required
            />
          </div>
          <button
            class={canvasSizeButtonStyle}
            onClick={(e) => {
              e.preventDefault();
              submitSizeChange();
            }}
            disabled={!isChangable()}
            style={{
              color: isChangable() ? 'var(--color-active)' : undefined,
              'border-color': isChangable() ? 'var(--color-active)' : undefined,
            }}
          >
            apply
          </button>
        </div>
        <div class={backgroundContainer}>
          <p class={sectionSubCaption}>background.</p>

          <div class={backgroundOptionsContainer}>
            <For each={CANVAS_BACKGROUND_PRESETS}>
              {(preset) => {
                const selected = () => matchesCanvasBackground(preset.color, canvasBackground());
                return (
                  <div title={preset.label} data-bg-preset={preset.label}>
                    <ColorBox
                      color={preset.color}
                      sizePx={18}
                      enableUsingSelection
                      currentColor={canvasBackground}
                      forceSelectionColor={selected() ? color.active : undefined}
                      onClick={() => setCanvasBackground(preset.color)}
                    />
                  </div>
                );
              }}
            </For>

            <div class={backgroundCustomContainer}>
              <div title='custom' data-bg-custom>
                <ColorBox
                  color={customHex()}
                  sizePx={18}
                  enableUsingSelection
                  currentColor={() => (isCustomBackground() ? customHex() : undefined)}
                  forceSelectionColor={isCustomBackground() ? color.active : undefined}
                  onClick={() => customColorInputRef?.click()}
                />
              </div>
              <input
                ref={(el) => (customColorInputRef = el)}
                type='color'
                class={hiddenColorInput}
                value={customHex()}
                onInput={(e) => applyCustomHex(e.currentTarget.value)}
                onChange={(e) => applyCustomHex(e.currentTarget.value)}
              />
              <input
                type='text'
                class={clsx(backgroundCustomInput, !isCustomBackground() && backgroundCustomInputInactive)}
                value={hexInputDraft()}
                maxLength={7}
                spellcheck={false}
                autocomplete='off'
                aria-label='Custom canvas background hex color'
                onInput={(e) => setHexInputDraft(e.currentTarget.value)}
                onBlur={(e) => applyCustomHex(e.currentTarget.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  e.stopImmediatePropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyCustomHex(e.currentTarget.value);
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setHexInputDraft(customHex());
                    e.currentTarget.blur();
                  }
                }}
              />
            </div>
          </div>
        </div>
        <div class={actionsContainer}>
          <Button onClick={() => centeringCanvas()}>Center Canvas.</Button>

          <Button onClick={() => fitCanvasInVisibleArea()} class={adjustZoomButtonStyle}>
            Adjust zoom.
          </Button>
        </div>
      </div>
    </SectionItem>
  );
};

export default CanvasSettings;

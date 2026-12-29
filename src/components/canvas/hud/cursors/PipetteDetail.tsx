import { css } from '@acab/ecsstatic';
import { isTransparent, RGBA, RGBAToHex, transparent, Vec2 } from '@sledge-pdm/engine';
import { color, ColorBox, fonts } from '@sledge-pdm/ui';
import { Component, createMemo, Show } from 'solid-js';
import { activeLayerId, project } from '~/engine';
import { currentColor } from '~/features/color';
import { getColorSelectionPreviewColor, getColorSelectionTargetColor, isColorSelectionPipetteActive } from '~/features/selection/color_selection';
import { interactStore } from '~/stores/EditorStores';

const pipetteDetailContainer = css`
  position: fixed;
  top: 0;
  left: 0;
  display: flex;
  flex-direction: row;
  pointer-events: none;
  align-items: center;
  margin-top: 16px;
  margin-left: 16px;
  padding: 4px;
  gap: 8px;
  border: 1px solid var(--color-border);
  background-color: var(--color-background);
  z-index: calc(var(--zindex-canvas-error-overlay) - 1);
`;

interface Props {
  mousePos: Vec2;
}

const PipetteDetail: Component<Props> = (props) => {
  const pointingColor = createMemo<RGBA | undefined>(() => {
    const x = Math.floor(interactStore.lastPointerOnCanvas.x);
    const y = Math.floor(interactStore.lastPointerOnCanvas.y);
    if (isColorSelectionPipetteActive()) {
      return getColorSelectionPreviewColor(x, y);
    }
    return project.layers.readPixel(activeLayerId(), x, y);
  });

  const currentReferenceColor = () => (isColorSelectionPipetteActive() ? getColorSelectionTargetColor() : currentColor());

  const pointingColorHex = createMemo<string | undefined>(() => {
    const c = pointingColor();
    return c
      ? RGBAToHex(c, {
          excludeAlpha: false,
          withSharp: true,
        })
      : undefined;
  });

  return (
    <div
      class={pipetteDetailContainer}
      style={{
        translate: `${props.mousePos.x}px ${props.mousePos.y}px`,
      }}
    >
      <Show
        when={pointingColorHex() !== undefined && !isTransparent(pointingColor() ?? transparent)}
        fallback={
          <p
            style={{
              'font-family': fonts.ZFB21,
              'text-transform': 'uppercase',
              color: color.onBackground,
              opacity: 0.7,
            }}
          >
            there is no color here.
          </p>
        }
      >
        <ColorBox currentColor={currentReferenceColor} color={pointingColorHex()!} sizePx={21} forceSelectionColor={color.onBackground} />

        <p
          style={{
            'font-family': fonts.ZFB21,
            'text-transform': 'uppercase',
            'font-size': '16px',
            'margin-bottom': '2px',
            color: color.onBackground,
          }}
        >
          {pointingColorHex()!.toUpperCase()}
        </p>
      </Show>
    </div>
  );
};

export default PipetteDetail;

import { css } from '@acab/ecsstatic';
import { Dropdown, Slider } from '@sledge-pdm/ui';
import { Component, createEffect, onCleanup, onMount } from 'solid-js';
import { activeLayerId } from '~/engine';
import { activeLayer, blendModeOptions, setLayerProp } from '~/features/layer';
import { flexRow } from '~/styles/styles';

const layerConfigRow = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
`;

const LayerListPropsRow: Component = () => {
  let opacityTargetLayerId: string | null = null;
  let activeOpacityRevisionId: string | undefined;

  const endOpacityDrag = () => {
    opacityTargetLayerId = null;
    activeOpacityRevisionId = undefined;
  };

  createEffect(() => {
    activeLayerId();
    endOpacityDrag();
  });

  onMount(() => {
    window.addEventListener('pointerup', endOpacityDrag);
    window.addEventListener('pointercancel', endOpacityDrag);
  });

  onCleanup(() => {
    window.removeEventListener('pointerup', endOpacityDrag);
    window.removeEventListener('pointercancel', endOpacityDrag);
    endOpacityDrag();
  });

  return (
    <div class={layerConfigRow}>
      <div
        class={flexRow}
        style={{
          width: '200px',
          height: 'auto',
        }}
      >
        <Dropdown
          value={activeLayer()?.blendMode}
          options={blendModeOptions}
          wheelSpin={true}
          onChange={(e) => {
            setLayerProp(activeLayer().id, 'blendMode', e);
          }}
        />
      </div>
      <div class={flexRow} style={{ width: '100%', 'align-items': 'center' }}>
        <p style={{ width: '40px' }}>{Math.ceil((activeLayer()?.opacity ?? 0) * 100)}%</p>
        <Slider
          value={activeLayer()?.opacity ?? 1}
          min={0}
          max={1}
          allowFloat={true}
          floatSignificantDigits={2}
          labelMode={'none'}
          onPointerDownOnValidArea={(e) => {
            const layer = activeLayer();
            if (!layer) return false;
            if (e.type === 'pointerdown') {
              opacityTargetLayerId = layer.id;
              activeOpacityRevisionId = undefined;
            }
            return true;
          }}
          onChange={(newValue) => {
            const isPointerDrag = opacityTargetLayerId !== null;
            const targetId = opacityTargetLayerId ?? activeLayer()?.id;
            if (!targetId) return;
            const revId = setLayerProp(targetId, 'opacity', newValue, {
              register: true,
              replaceRevisionId: isPointerDrag ? activeOpacityRevisionId : undefined,
            });
            if (isPointerDrag && revId) {
              activeOpacityRevisionId = revId;
            }
          }}
        />
      </div>
    </div>
  );
};

export default LayerListPropsRow;

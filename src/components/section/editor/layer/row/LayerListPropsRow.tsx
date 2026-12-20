import { css } from '@acab/ecsstatic';
import { Dropdown, Slider } from '@sledge-pdm/ui';
import { debounce } from '@solid-primitives/scheduled';
import { Component, onCleanup } from 'solid-js';
import { projectSession } from '~/engine';
import { beginEditSession } from '~/features/edit_session';
import { activeLayer, blendModeOptions, findLayerById, setLayerProp } from '~/features/layer';
import { flexRow } from '~/styles/styles';
import { updateFrascoCanvas } from '~/webgl/service';

const layerConfigRow = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
`;

const LayerListPropsRow: Component = () => {
  let opacityBeforeHistorySet: number | null = null;
  let opacityTargetLayerId: string | null = null;
  let endSession: (() => void) | undefined;

  const setHistory = () => {
    if (opacityTargetLayerId === null || opacityBeforeHistorySet === null) return;
    const layer = findLayerById(opacityTargetLayerId);
    if (layer && layer.opacity !== opacityBeforeHistorySet) {
      projectSession.commitLayerPropsPreview(`${layer.name} / props change`, '/assets/icons/actions/layer.png');
    } else {
      projectSession.cancelLayerPropsPreview();
    }

    opacityBeforeHistorySet = null;
    opacityTargetLayerId = null;

    endSession?.();
    endSession = undefined;
  };

  const setHistoryDebounced = debounce(setHistory, 200);

  const settlePendingOpacity = () => {
    setHistoryDebounced.clear();
    setHistory();
  };

  const openOpacitySession = () => {
    if (endSession) return;
    endSession = beginEditSession({
      label: 'layer opacity',
      isExclusive: () => opacityTargetLayerId !== null,
      interrupt: settlePendingOpacity,
      finalize: settlePendingOpacity,
    });
  };

  onCleanup(() => {
    settlePendingOpacity();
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
          value={activeLayer()?.mode}
          options={blendModeOptions}
          wheelSpin={true}
          onChange={(e) => {
            setLayerProp(activeLayer().id, 'mode', e);
          }}
        />
      </div>
      <div class={flexRow} style={{ width: '100%', 'align-items': 'center' }}>
        <p style={{ width: '40px' }}>{Math.ceil(activeLayer()?.opacity * 100)}%</p>
        <Slider
          value={activeLayer()?.opacity}
          min={0}
          max={1}
          allowFloat={true}
          floatSignificantDigits={2}
          labelMode={'none'}
          onPointerDownOnValidArea={(_e) => {
            const layer = activeLayer();
            opacityBeforeHistorySet = layer.opacity;
            opacityTargetLayerId = layer.id;
            return true;
          }}
          onChange={(newValue) => {
            if (opacityTargetLayerId) {
              if (projectSession.setLayerPropsPreview(opacityTargetLayerId, { opacity: newValue })) {
                updateFrascoCanvas('Layer opacity preview');
              }
              setHistoryDebounced();
              openOpacitySession();
            }
          }}
        />
      </div>
    </div>
  );
};

export default LayerListPropsRow;

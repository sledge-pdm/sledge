import { css } from '@acab/ecsstatic';
import { color } from '@sledge-pdm/ui';
import { Component } from 'solid-js';
import LayerListIconButton from '~/components/section/editor/layer/row/LayerListIconButton';
import { layerIds, layerSelectionEnabled, project } from '~/engine';
import { addLayer, findLayerById, toggleLayerVisibility } from '~/features/layer';
import { clearLayersFromUser, duplicateLayers, getSelectedLayers, mergeToBelowLayer, removeLayersFromUser } from '~/features/layer/service';
import { errorButton, flexRow } from '~/styles/styles';

const iconsContainer = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  margin-left: 2px;
`;

const addRemoveContainer = css`
  display: flex;
  flex-direction: row;
  margin-left: auto;
  gap: 8px;
`;

const LayerListButtonsRow: Component = () => {
  const targets = () => getSelectedLayers();
  const targetCount = () => targets().length;
  const targetLayerId = () => targets()[0];
  const areTargetsVisible = () => targets().every((id) => findLayerById(id)?.visible);
  const visibilityIcon = () => (areTargetsVisible() ? '/assets/icons/layer/visible_9.png' : '/assets/icons/layer/invisible_9.png');
  const visibilityTitle = () => (areTargetsVisible() ? 'hide selected layer(s).' : 'show selected layer(s).');
  const isBottomLayerTarget = () => {
    const ids = layerIds();
    return ids.indexOf(targetLayerId()) === ids.length - 1;
  };
  const isRemoveDisabled = () => {
    const count = layerIds().length;
    return count <= 1 || count === targetCount();
  };

  return (
    <div class={flexRow}>
      <div class={iconsContainer}>
        <LayerListIconButton
          iconSrc={'/assets/icons/layer/clear_9.png'}
          title={'clear selected layer(s).'}
          onClick={async () => await clearLayersFromUser()}
        />
        <LayerListIconButton
          iconSrc={visibilityIcon()}
          title={visibilityTitle()}
          onClick={() => {
            toggleLayerVisibility();
          }}
        />
        <LayerListIconButton
          iconSrc={'/assets/icons/layer/duplicate_9.png'}
          title={'duplicate selected layer(s).'}
          onClick={() => {
            duplicateLayers();
          }}
        />
        <LayerListIconButton
          iconSrc={'/assets/icons/layer/merge_down_9.png'}
          title={'merge down to below layer.'}
          disabled={targetCount() !== 1 || isBottomLayerTarget()}
          onClick={async () => {
            const target = targetLayerId();
            if (target) {
              await mergeToBelowLayer(target);
            }
          }}
        />
        <LayerListIconButton
          iconSrc={'/assets/icons/layer/selection_mode_9.png'}
          title={'toggle layer selection mode.'}
          iconColor={layerSelectionEnabled() ? color.enabled : color.onBackground}
          onClick={() => {
            project.layers.setSelected(!project.layers.selectionEnabled, new Set());
          }}
        />
      </div>
      <div class={addRemoveContainer}>
        <button
          onClick={() => {
            addLayer({ name: 'layer 1' });
          }}
        >
          + ADD.
        </button>
        <button
          class={errorButton}
          disabled={isRemoveDisabled()}
          onClick={async () => {
            await removeLayersFromUser();
          }}
        >
          - REMOVE.
        </button>
      </div>
    </div>
  );
};

export default LayerListButtonsRow;

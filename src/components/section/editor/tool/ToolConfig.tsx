import { css } from '@acab/ecsstatic';
import { Dropdown, Slider } from '@sledge-pdm/ui';
import { Component, Match, Show, Switch } from 'solid-js';
import { SelectionModeSelector } from '~/components/global/common/SelectionModeSelector';
import BrushToolConfig from '~/components/section/editor/tool/BrushToolConfig';
import ToolConfigRow, { toolConfigForm } from '~/components/section/editor/tool/ToolConfigRow';
import { selectionManager } from '~/features/selection/SelectionManager';
import { getCurrentPresetConfig, updateToolPresetConfig } from '~/features/tools/ToolController';
import { AutoSelectionPresetConfig, FillPresetConfig, LassoSelectionPresetConfig, TOOL_CATEGORIES, ToolCategoryId } from '~/features/tools/ToolTypes';
import { toolStore } from '~/stores/EditorStores';

const configContent = css`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 10px 0 5px;
`;

interface Props {
  toolId: ToolCategoryId;
}

const ToolConfig: Component<Props> = (props) => {
  const selectedPreset = () => toolStore.presets[props.toolId]?.selected;
  const config = () => getCurrentPresetConfig(props.toolId);

  const handleConfigChange = (key: string, value: any) => {
    const presetName = selectedPreset();
    if (!presetName) return;
    updateToolPresetConfig(props.toolId, presetName, key, value);
  };

  return (
    <Show when={config()}>
      {(currentConfig) => (
        <div class={configContent}>
          <Switch>
            <Match when={props.toolId === TOOL_CATEGORIES.PEN}>
              <BrushToolConfig categoryId='pen' config={currentConfig()} onChange={handleConfigChange} />
            </Match>
            <Match when={props.toolId === TOOL_CATEGORIES.ERASER}>
              <BrushToolConfig categoryId='eraser' config={currentConfig()} onChange={handleConfigChange} />
            </Match>
            <Match when={props.toolId === TOOL_CATEGORIES.FILL}>
              {(() => {
                const fillConfig = () => currentConfig() as FillPresetConfig;
                return (
                  <div class={toolConfigForm}>
                    <ToolConfigRow label='Threshold'>
                      <Slider
                        labelMode='left'
                        labelWidth={60}
                        value={fillConfig().threshold}
                        min={0}
                        max={255}
                        allowFloat={false}
                        allowDirectInput
                        wheelSpin
                        onChange={(v) => handleConfigChange('threshold', v)}
                      />
                    </ToolConfigRow>
                    <Show when={selectionManager.hasSelection()}>
                      <ToolConfigRow label='Selection Fill'>
                        <Dropdown
                          value={fillConfig().selectionFillMode!}
                          options={[
                            { value: 'area', label: 'selection area' },
                            { value: 'inside', label: 'inside selection' },
                            { value: 'ignore', label: 'ignore selection' },
                          ]}
                          onChange={(v) => handleConfigChange('selectionFillMode', v)}
                        />
                      </ToolConfigRow>
                    </Show>
                  </div>
                );
              })()}
            </Match>
            <Match when={props.toolId === TOOL_CATEGORIES.RECT_SELECTION}>
              <div class={toolConfigForm}>
                <ToolConfigRow label='Mode'>
                  <SelectionModeSelector />
                </ToolConfigRow>
              </div>
            </Match>
            <Match when={props.toolId === TOOL_CATEGORIES.LASSO_SELECTION}>
              {(() => {
                const lassoConfig = () => currentConfig() as LassoSelectionPresetConfig;
                return (
                  <div class={toolConfigForm}>
                    <ToolConfigRow label='Mode'>
                      <SelectionModeSelector />
                    </ToolConfigRow>
                    <ToolConfigRow label='fill mode'>
                      <Dropdown
                        value={lassoConfig().fillMode!}
                        options={[
                          { value: 'nonzero', label: 'nonzero' },
                          { value: 'evenodd', label: 'evenodd' },
                        ]}
                        onChange={(v) => handleConfigChange('fillMode', v)}
                      />
                    </ToolConfigRow>
                  </div>
                );
              })()}
            </Match>
            <Match when={props.toolId === TOOL_CATEGORIES.AUTO_SELECTION}>
              {(() => {
                const autoConfig = () => currentConfig() as AutoSelectionPresetConfig;
                return (
                  <div class={toolConfigForm}>
                    <ToolConfigRow label='Mode'>
                      <SelectionModeSelector />
                    </ToolConfigRow>
                    <ToolConfigRow label='Threshold'>
                      <Slider
                        labelMode='left'
                        labelWidth={60}
                        value={autoConfig().threshold}
                        min={0}
                        max={255}
                        allowFloat={false}
                        allowDirectInput
                        wheelSpin
                        onChange={(v) => handleConfigChange('threshold', v)}
                      />
                    </ToolConfigRow>
                  </div>
                );
              })()}
            </Match>
          </Switch>
        </div>
      )}
    </Show>
  );
};

export default ToolConfig;

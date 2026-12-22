import { Dropdown } from '@sledge-pdm/ui';
import { Component } from 'solid-js';
import { ToolCategoryId } from '~/features/tools/ToolTypes';
import { setToolStore, toolStore } from '~/stores/EditorStores';

interface Props {
  toolId: ToolCategoryId;
}

const ToolPresetDropDown: Component<Props> = (props) => {
  const presets = () => toolStore.presets[props.toolId];
  const selectedPreset = () => presets()?.selected;

  const presetOptions = () => {
    if (!presets()?.options) return [];
    return Object.keys(presets()!.options).map((key) => ({ label: key, value: key }));
  };

  return (
    <Dropdown
      noBackground={false}
      options={presetOptions()}
      value={selectedPreset() ?? 'default'}
      onChange={(v) => {
        setToolStore('presets', props.toolId, 'selected', v);
      }}
    />
  );
};

export default ToolPresetDropDown;

import { Component } from 'solid-js';
import ConfigItem, { ConfigToggle } from '~/components/config/ConfigItem';
import { configFormFieldHeader } from '~/components/config/ConfigStyles';
import { globalConfig, setGlobalConfig } from '~/stores/GlobalStores';

const ProtectionConfigSection: Component = () => {
  return (
    <>
      <p class={configFormFieldHeader}>LAYER.</p>
      <ConfigItem label='confirm before remove' tips='require confirm before removing layer. if disabled, skip confirm.'>
        <ConfigToggle
          checked={globalConfig.editor.requireConfirmBeforeLayerRemove}
          onChange={(v) => setGlobalConfig('editor', 'requireConfirmBeforeLayerRemove', v)}
        />
      </ConfigItem>
      <ConfigItem label='confirm before clear' tips='require confirm before clearing layer. if disabled, skip confirm.'>
        <ConfigToggle
          checked={globalConfig.editor.requireConfirmBeforeLayerClear}
          onChange={(v) => setGlobalConfig('editor', 'requireConfirmBeforeLayerClear', v)}
        />
      </ConfigItem>
    </>
  );
};

export default ProtectionConfigSection;

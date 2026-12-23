import { css } from '@acab/ecsstatic';
import { clsx } from '@sledge-pdm/ui';
import { Component, For, Show } from 'solid-js';
import ToolPresetManager from '~/components/section/editor/tool/ToolPresetManager';
import SectionItem from '~/components/section/SectionItem';
import { sectionContent } from '~/components/section/SectionStyles';
import { ToolCategoryId } from '~/features/tools/ToolTypes';
import { toolStore } from '~/stores/EditorStores';
import ToolItem from './ToolItem';

const toolsList = css`
  display: flex;
  flex-direction: row;
  gap: 2px;
`;

const toolsSectionContent = css`
  gap: 8px;
  padding: 8px 6px 10px 8px;
`;

const mainTools: ToolCategoryId[] = ['pen', 'eraser', 'fill', 'rectSelection', 'lassoSelection', 'autoSelection', 'move'];

const Tools: Component = () => {
  return (
    <SectionItem id='editor.tool' title='tools.' sizing='fixed'>
      <div class={clsx(sectionContent, toolsSectionContent)}>
        <div class={toolsList}>
          <For each={mainTools}>
            {(categoryId) => {
              const isInUse = () => categoryId === toolStore.activeToolCategory;
              return <ToolItem categoryId={categoryId} isInUse={isInUse()} />;
            }}
          </For>
        </div>
        <Show when={mainTools.includes(toolStore.activeToolCategory)}>
          <div>
            <ToolPresetManager toolId={toolStore.activeToolCategory} />
          </div>
        </Show>
      </div>
    </SectionItem>
  );
};

export default Tools;

import { Component } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import Color from '~/components/section/editor/color/Color';
import Images from '~/components/section/editor/images/Images';
import LayerList from '~/components/section/editor/layer/LayerList';
import Tools from '~/components/section/editor/tool/Tools';
import Effects from '~/components/section/effects/Effects';
import Explorer from '~/components/section/explorer/Explorer';
import Export from '~/components/section/export/Export';
import History from '~/components/section/history/History';
import Performance from '~/components/section/performance/Performance';
import CanvasSettings from '~/components/section/project/CanvasSettings';
import Project from '~/components/section/project/Project';
import Snapshots from '~/components/section/project/Snapshots';
import type { SectionTab } from '~/stores/editor/SidebarLayout';

export const EditorTab: Component = () => {
  return (
    <>
      <Color />
      <Tools />
      <LayerList />
    </>
  );
};

export const EffectsTab: Component = () => {
  return (
    <>
      <Effects />
    </>
  );
};

export const ExplorerTab: Component = () => {
  return (
    <>
      <Explorer />
    </>
  );
};

export const HistoryTab: Component = () => {
  return (
    <>
      <History />
    </>
  );
};

export const ProjectTab: Component = () => {
  return (
    <>
      <Project />
      <CanvasSettings />
      <Images />
      <Snapshots />
    </>
  );
};

export const ExportTab: Component = () => {
  return (
    <>
      <Export />
    </>
  );
};

export const PerformanceTab: Component = () => {
  return (
    <>
      <Performance />
    </>
  );
};

export const SECTION_TAB_COMPONENTS: Record<SectionTab, Component> = {
  editor: EditorTab,
  effects: EffectsTab,
  explorer: ExplorerTab,
  project: ProjectTab,
  export: ExportTab,
  history: HistoryTab,
  perf: PerformanceTab,
};

export const SectionTabContent: Component<{ tab: SectionTab }> = (props) => {
  return <Dynamic component={SECTION_TAB_COMPONENTS[props.tab]} />;
};

import { Component, createSignal, Show } from 'solid-js';
import ExportContent from '~/components/section/export/ExportContent';
import SectionItem from '~/components/section/SectionItem';
import { core } from '~/utils/platform';
import ExportContentBrowser from './ExportContentBrowser';

const [requestedExportPath, setRequestedExportPath] = createSignal<{ path: string; seq: number } | undefined>(undefined);
let requestSeq = 0;

export const getRequestedExportPath = requestedExportPath;

export function openExportWithPath(path: string) {
  setRequestedExportPath({ path, seq: ++requestSeq });
}

const Export: Component = () => {
  return (
    <SectionItem id='export.main' title='export.' sizing='fill' scrollable>
      <Show when={core.isTauri()} fallback={<ExportContentBrowser />}>
        <ExportContent />
      </Show>
    </SectionItem>
  );
};

export default Export;

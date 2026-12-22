import { css } from '@acab/ecsstatic';
import { Nothing } from '@sledge-pdm/ui';
import { Component, createEffect, createSignal, Show } from 'solid-js';
import SectionItem from '~/components/section/SectionItem';
import { lastSavedAt } from '~/engine';
import { formatBytes } from '~/features/perf';
import { ioStore } from '~/stores/EditorStores';
import { normalizeJoin } from '~/utils/FileUtils';
import { revealInFileBrowser } from '~/utils/NativeOpener';
import { FileInfo, fs } from '~/utils/platform';
import { sectionContent } from '../SectionStyles';

const projectContentStyle = css`
  margin-top: 16px;
`;
const locationGrid = css`
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 16px;
  overflow: hidden;
  margin-bottom: 8px;
`;

const locationLabelStyle = css`
  font-family: ZFB03;
  opacity: 0.8;
`;

const locationValueStyle = css`
  overflow-wrap: break-word;
`;

const Project: Component = () => {
  const [savedStat, setSavedStat] = createSignal<FileInfo>();

  createEffect(() => {
    const dir = ioStore.savedLocation.path;
    const name = ioStore.savedLocation.name;
    lastSavedAt();
    if (!dir || !name) {
      setSavedStat(undefined);
      return;
    }
    let cancelled = false;
    const fullPath = normalizeJoin(dir, name);
    void fs
      .stat(fullPath)
      .then((fileStat) => {
        if (!cancelled) setSavedStat(fileStat);
      })
      .catch(() => {
        if (!cancelled) setSavedStat(undefined);
      });
    return () => {
      cancelled = true;
    };
  });

  const openFolderInExplorer = () => {
    const loc = ioStore.savedLocation;
    if (!loc || !loc.path) return;
    revealInFileBrowser(normalizeJoin(loc.path));
  };

  const revealFileInExplorer = () => {
    const loc = ioStore.savedLocation;
    if (!loc || !loc.path || !loc.name) return;
    revealInFileBrowser(normalizeJoin(loc.path, loc.name));
  };

  return (
    <SectionItem title='project.'>
      <div class={`${sectionContent} ${projectContentStyle}`}>
        <Show when={ioStore.savedLocation.name} fallback={<Nothing>unsaved project.</Nothing>}>
          <div class={locationGrid}>
            <p class={locationLabelStyle}>path</p>
            <Show when={ioStore.savedLocation.path} fallback={<Nothing>unknown.</Nothing>}>
              <a class={locationValueStyle} onClick={() => openFolderInExplorer()} title={'click to open in explorer.'}>
                {ioStore.savedLocation.path || '<unknown>'}
              </a>
            </Show>
            <p class={locationLabelStyle}>file</p>
            <Show when={ioStore.savedLocation.name} fallback={<Nothing>unknown.</Nothing>}>
              <a class={locationValueStyle} onClick={() => revealFileInExplorer()} title={'click to open in explorer.'}>
                {ioStore.savedLocation.name || '<unknown>'}
              </a>
            </Show>
            <p class={locationLabelStyle}>size</p>
            <Show when={savedStat()} fallback={<Nothing>unknown.</Nothing>}>
              <p>{formatBytes(savedStat()!.size ?? 0)}</p>
            </Show>
          </div>
        </Show>
      </div>
    </SectionItem>
  );
};

export default Project;

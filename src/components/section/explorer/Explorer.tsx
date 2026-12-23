import { css } from '@acab/ecsstatic';
import { clsx, color, Dropdown, DropdownOption, Icon, MenuList, Nothing } from '@sledge-pdm/ui';
import { Component, createEffect, createMemo, createSignal, For, Match, onCleanup, onMount, Show, Switch } from 'solid-js';
import { createStore } from 'solid-js/store';
import { Portal } from 'solid-js/web';
import Breadcrumbs from '~/components/section/explorer/Breadcrumbs';
import FileItem, { FilesConfig } from '~/components/section/explorer/item/FileItem';
import { getParentDirectory, normalizeDirectoryPath } from '~/components/section/explorer/utils/path';
import SectionItem from '~/components/section/SectionItem';
import { sectionPinnedArea, sectionScrollArea } from '~/components/section/SectionStyles';
import { showTabContent } from '~/features/config/TabContentController';
import { isOpenableFile } from '~/features/io/Extensions';
import { appearanceStore, ioStore, setAppearanceStore } from '~/stores/EditorStores';
import { FileLocation } from '~/types/FileLocation';
import { exportDir, getDefinedDriveLetters, normalizeJoin, normalizePath } from '~/utils/FileUtils';
import { revealInFileBrowser } from '~/utils/NativeOpener';
import { dialog, DirEntry, fs } from '~/utils/platform';
import { openExportWithPath } from '../export/Export';
import { useExplorerNavigation } from './utils/useExplorerNavigation';

const explorerPinnedArea = css`
  gap: 6px;
`;

const explorerScrollArea = css`
  padding: 6px 10px 10px 10px;
`;

const navigationPanel = css`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const navigationRow = css`
  display: flex;
  flex-direction: row;
  width: 100%;
  align-items: center;
  background: var(--color-surface);
  padding: 4px 8px;
`;

const menuButtonContainer = css`
  position: relative;
  display: flex;
  flex-direction: column;
`;

const iconButton = css`
  padding: 3px;
  cursor: pointer;
`;

const pathInput = css`
  font-family: PM10;
  font-size: 10px;
  letter-spacing: 1px;
  padding: 0;
  flex-grow: 1;
`;

const controlsRow = css`
  display: flex;
  flex-direction: row;
  width: 100%;
  gap: 6px;
  align-items: center;
`;

const controlButtonsRow = css`
  display: flex;
  flex-direction: row;
  gap: 4px;
  align-items: center;
  margin-left: auto;
`;

const entriesContainer = css`
  display: flex;
  flex-direction: row;
  width: 100%;
  height: auto;
  overflow: hidden;
  flex-wrap: wrap;
`;

const errorText = css`
  color: var(--color-error);
`;

const Explorer: Component = () => {
  let inputRef: HTMLInputElement | undefined = undefined;

  const [configStore, setConfigStore] = createStore<FilesConfig>({
    showOnlySledgeOpenable: true,
    twoColumns: false,
    pathEditMode: false,
  });
  const { currentPath, content, replace, push, back, forward } = useExplorerNavigation<DirEntry[]>({
    read: async (path) => sortEntries(await fs.readDir(normalizePath(path))),
    onReadError: async (path) => {
      await dialog.message(`Couldn't open directory.\n${normalizePath(path)}`, {
        kind: 'warning',
        title: 'Explorer',
        okLabel: 'OK',
      });
    },
  });
  createEffect(() => {
    // only a path that has been opened becomes current, so a path that cannot be opened is never saved here
    const newPath = currentPath();
    if (newPath) setAppearanceStore('explorerPath', newPath);
  });

  // set when none of the initial paths could be opened
  const [initialOpenFailed, setInitialOpenFailed] = createSignal(false);
  const entries = createMemo<DirEntry[] | undefined>(() => content() ?? (initialOpenFailed() ? undefined : []));
  const visibleEntries = createMemo<DirEntry[] | undefined>(() => {
    const currentEntries = entries();
    if (!currentEntries) return currentEntries;
    if (!configStore.showOnlySledgeOpenable) return currentEntries;
    return currentEntries.filter((entry) => {
      if (!entry.isFile) return true;
      return isOpenableFile(entry.name);
    });
  });
  const [pathDraft, setPathDraft] = createSignal<string>('');
  const [driveLetters, setDriveLetters] = createSignal<string[] | undefined>(undefined);

  let skipBlurApply = false;

  const driveRootFromLetter = (letter: string | undefined): string | undefined => {
    if (!letter) return undefined;
    const upper = letter.trim().toUpperCase();
    if (!upper || upper.length === 0 || !/^[A-Z]$/.test(upper)) return undefined;
    const normalized = normalizeDirectoryPath(`${upper}:`);
    return normalized || undefined;
  };

  const driveRootFromPath = (path: string | undefined): string | undefined => {
    if (!path) return undefined;
    const normalized = normalizeDirectoryPath(path);
    if (!normalized) return undefined;
    const match = normalized.match(/^([a-zA-Z]):/);
    if (!match) return undefined;
    return driveRootFromLetter(match[1]);
  };

  const sortEntries = (items: DirEntry[]): DirEntry[] => {
    return items.sort((a, b) => {
      if (a.isDirectory && !b.isDirectory) return -1;
      if (!a.isDirectory && b.isDirectory) return 1;
      return a.name.localeCompare(b.name);
    });
  };

  const applyPathDraft = async () => {
    const rawDraft = pathDraft();
    if (rawDraft.trim()) {
      const normalizedDraft = normalizeDirectoryPath(rawDraft);
      if (normalizedDraft && normalizedDraft !== currentPath()) {
        // prevent pushing same path
        await push(normalizedDraft);
      }
    }
    setPathDraft(currentPath());
    setConfigStore('pathEditMode', false);
  };

  const handleMouseDown = (e: MouseEvent) => {
    // prevent if canvas area focused
    if ((e.target as HTMLElement).closest('#canvas-area')) return;

    if (e.button === 3) {
      e.preventDefault();
      back();
    } else if (e.button === 4) {
      e.preventDefault();
      forward();
    }
  };

  onMount(async () => {
    const openPath = ioStore.savedLocation.path ? normalizePath(ioStore.savedLocation.path) : undefined;
    const fallbackPath = await exportDir();
    const editorSavedPath = appearanceStore.explorerPath ?? undefined;
    // the saved path may no longer exist (removed folder, disconnected drive). fall back to the next one.
    const candidates = [editorSavedPath, openPath, fallbackPath].filter((path): path is string => !!path);
    let opened = false;
    for (const path of new Set(candidates)) {
      if (await replace(path)) {
        opened = true;
        break;
      }
    }
    setInitialOpenFailed(!opened);
    setPathDraft(currentPath());

    setDriveLetters(await getDefinedDriveLetters());

    window.addEventListener('mousedown', handleMouseDown);
  });

  onCleanup(() => {
    window.removeEventListener('mousedown', handleMouseDown);
  });

  const enterEditMode = () => {
    setPathDraft(currentPath());
    setConfigStore('pathEditMode', true);
    skipBlurApply = false;
    setTimeout(() => {
      inputRef?.focus();
      inputRef?.select();
    }, 0);
  };

  let menuButtonRef: HTMLDivElement | undefined;
  const [isMenuOpened, setMenuOpened] = createSignal<boolean>(false);
  const [menuAnchor, setMenuAnchor] = createSignal<{ top: number; right: number }>({ top: 0, right: 0 });

  const toggleMenu = () => {
    const next = !isMenuOpened();
    if (next && menuButtonRef) {
      const rect = menuButtonRef.getBoundingClientRect();
      setMenuAnchor({
        top: rect.bottom + 4,
        right: Math.max(0, window.innerWidth - rect.right),
      });
    }
    setMenuOpened(next);
  };

  return (
    <SectionItem id='explorer.main' title='explorer.' sizing='fill' scrollable={false}>
      <div class={clsx(sectionPinnedArea, explorerPinnedArea)}>
        <div class={controlsRow}>
          {/* drive letters only exist on Windows; the buttons next to it are for every platform */}
          <Show when={driveLetters()}>
            <Dropdown
              align='left'
              wheelSpin={false}
              options={driveLetters()!
                .map((letter) => driveRootFromLetter(letter))
                .filter((root): root is string => !!root)
                .map<DropdownOption<string>>((root) => ({
                  label: root,
                  value: root,
                }))}
              value={driveRootFromPath(currentPath()) ?? ''}
              onChange={async (v) => {
                setPathDraft(v);
                push(v);
              }}
            />
          </Show>
          <div class={controlButtonsRow}>
            <div class={iconButton} onClick={() => enterEditMode()}>
              <Icon src={'/assets/icons/files/edit.png'} base={8} hoverColor={color.accent} />
            </div>
            <div
              class={iconButton}
              onClick={() => {
                const parent = getParentDirectory(currentPath());
                if (parent) push(parent);
              }}
            >
              <Icon src={'/assets/icons/files/folder_up.png'} base={8} hoverColor={color.accent} />
            </div>
            <div class={iconButton} onClick={() => setConfigStore('twoColumns', (v) => !v)}>
              <Icon
                src={configStore.twoColumns ? '/assets/icons/files/two_column.png' : '/assets/icons/files/one_column.png'}
                base={8}
                hoverColor={color.accent}
              />
            </div>
            <div class={iconButton} title='show only files that sledge can open.' onClick={() => setConfigStore('showOnlySledgeOpenable', (v) => !v)}>
              <Icon src={'/assets/icons/files/file_sledge.png'} base={8} color={configStore.showOnlySledgeOpenable ? color.enabled : color.muted} />
            </div>
            <div
              ref={(el) => (menuButtonRef = el)}
              class={menuButtonContainer}
              onMouseDown={(e) => {
                e.stopPropagation();
              }}
            >
              <div
                class={iconButton}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  toggleMenu();
                }}
              >
                <Icon src={'/assets/icons/misc/vert_dots.png'} base={8} hoverColor={color.accent} />
              </div>
              <Show when={isMenuOpened()}>
                <Portal>
                  <MenuList
                    align='right'
                    onClose={() => setMenuOpened(false)}
                    closeByOutsideClick
                    style={{
                      position: 'fixed',
                      top: `${menuAnchor().top}px`,
                      right: `${menuAnchor().right}px`,
                      left: 'auto',
                    }}
                    options={[
                      {
                        type: 'item',
                        label: 'open in explorer',
                        onSelect: async () => {
                          await revealInFileBrowser(currentPath());
                        },
                      },
                      {
                        type: 'item',
                        label: 'back to saved folder',
                        disabled: !ioStore.savedLocation.path || !ioStore.savedLocation.name,
                        onSelect: () => {
                          if (ioStore.savedLocation.path) push(ioStore.savedLocation.path);
                        },
                      },
                      {
                        type: 'item',
                        label: 'Export to this folder',
                        onSelect: () => {
                          showTabContent('export', 'rightSide');
                          openExportWithPath(currentPath());
                        },
                      },
                    ]}
                  />
                </Portal>
              </Show>
            </div>
          </div>
        </div>

        <div class={navigationPanel}>
          <div class={navigationRow} onDblClick={() => enterEditMode()}>
            <Show when={configStore.pathEditMode} fallback={<Breadcrumbs path={currentPath()} onNavigate={(value) => push(value)} />}>
              <input
                ref={(ref) => (inputRef = ref)}
                class={pathInput}
                style={{
                  opacity: configStore.pathEditMode ? 1 : 0.4,
                }}
                value={pathDraft()}
                onInput={(e) => {
                  setPathDraft(e.currentTarget.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    skipBlurApply = false;
                    inputRef?.blur();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    skipBlurApply = true;
                    setPathDraft(currentPath());
                    setConfigStore('pathEditMode', false);
                    inputRef?.blur();
                  }
                }}
                onBlur={async () => {
                  if (skipBlurApply) {
                    skipBlurApply = false;
                    return;
                  }
                  if (!configStore.pathEditMode) return;
                  await applyPathDraft();
                }}
              />
            </Show>
          </div>
        </div>
      </div>

      <div class={clsx(sectionScrollArea, explorerScrollArea)}>
        <div class={entriesContainer}>
          <Switch
            fallback={
              <For each={visibleEntries()}>
                {(entry) => {
                  const path = normalizeJoin(currentPath(), entry.name);
                  const location: FileLocation = {
                    name: entry.name,
                    path: currentPath(),
                  };

                  const openPath =
                    ioStore.savedLocation.path && ioStore.savedLocation.name
                      ? normalizeJoin(ioStore.savedLocation.path, ioStore.savedLocation.name)
                      : undefined;
                  const isMe = openPath && openPath === path;
                  const isPartOfMe = openPath && openPath.startsWith(path.endsWith('/') ? path : path + '/');

                  return (
                    <FileItem
                      config={configStore}
                      location={location}
                      entry={entry}
                      isMe={!!isMe}
                      isPartOfMe={!!isPartOfMe}
                      onClick={() => {
                        if (entry.isDirectory) {
                          push(path);
                          return true;
                        }
                        return false;
                      }}
                    />
                  );
                }}
              </For>
            }
          >
            <Match when={entries() === undefined}>
              <p class={errorText}>failed to open directory.</p>
            </Match>
            <Match when={entries() !== undefined && (visibleEntries()?.length ?? 0) === 0}>
              <Nothing>no files.</Nothing>
              <Show when={configStore.showOnlySledgeOpenable}>
                <Nothing>try turning off filter config.</Nothing>
              </Show>
            </Match>
          </Switch>
        </div>
      </div>
    </SectionItem>
  );
};

export default Explorer;

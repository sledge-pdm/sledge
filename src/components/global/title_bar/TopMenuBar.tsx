import { css } from '@acab/ecsstatic';
import { color, fonts, MenuListOption } from '@sledge-pdm/ui';
import { Component, createMemo, createSignal, onMount, Show } from 'solid-js';
import { reconcile } from 'solid-js/store';
import CanvasControlMenu from '~/components/global/title_bar/CanvasControlMenu';
import { TopMenuBarItem, TopMenuBarItemProps } from '~/components/global/title_bar/TopMenuBarItem';
import { SECTION_TAB_CONTROLS } from '~/config/SectionTabConfig';
import { isBusy } from '~/features/busy';
import { fitCanvasInVisibleArea } from '~/features/canvas';
import { isTabControlVisible, toggleTabControlVisibility } from '~/features/config/TabControlController';
import { clipboardCopy, clipboardCut, clipboardPaste } from '~/features/io/clipboard/ClipboardActions';
import { tryGetImageFromClipboard } from '~/features/io/clipboard/ClipboardUtils';
import { saveEditorStateImmediate } from '~/features/io/editor/save';
import { isSledgeProjectFile } from '~/features/io/Extensions';
import { loadProject } from '~/features/io/project/ProjectLoader';
import { openExistingProject, openNewEditorWindow, openNewProjectWithClipboard, openProjectWithExplorer } from '~/features/io/window';
import { activeLayer } from '~/features/layer';
import { flipAllLayer, rotateAllLayer } from '~/features/layer/service';
import { openColorSelectionDialog } from '~/features/selection/color_selection';
import { selectionManager } from '~/features/selection/SelectionManager';
import { createDefaultAppearanceStore, sanitizeAppearanceStore } from '~/stores/editor/AppearanceStore';
import { appearanceStore, ioStore, setAppearanceStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';
import { ContextMenuItems } from '~/utils/ContextMenuItems';
import { normalizeJoin } from '~/utils/FileUtils';
import { dialog, window as platformWindow } from '~/utils/platform';
import { openWindow } from '~/utils/WindowUtils';
import SaveSection from './SaveSection';
import { UpdateSection } from './UpdateSection';

// no background of its own: it would paint over the title bar's inset bevel, which is drawn on the
// parent. the parent is always --color-controls where this is mounted.
const topMenuBarRoot = css`
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 28px;
  align-items: end;
  padding-left: 14px;
  padding-right: 8px;
  padding-bottom: 3px;
  z-index: var(--zindex-title-bar);
`;

const menuListLeft = css`
  display: flex;
  flex-direction: row;
  flex-grow: 1;
  gap: 4px;
`;

const menuListCanvasControls = css`
  display: flex;
  flex-direction: row;
  height: 100%;
  align-items: center;
`;

const menuListRight = css`
  display: flex;
  flex-direction: row;
`;

const saveSectionContainer = css`
  display: flex;
  flex-direction: row;
  align-self: center;
`;

const itemsContainer = css`
  margin-left: 8px;
`;

const TopMenuBar: Component = () => {
  let canvasControlsRef: HTMLDivElement | undefined;

  const [isDecorated, setIsDecorated] = createSignal(true);
  onMount(async () => {
    setIsDecorated(await platformWindow.getCurrentWindow().isDecorated());
  });

  const getCurrentEditTarget = () => {
    if (selectionManager.hasSelection()) {
      return 'selection';
    }
    return `layer: ${activeLayer()?.name}`;
  };

  const recentFileItems = createMemo<MenuListOption[]>(() => {
    if (ioStore.recentFiles.length > 0) {
      return [
        { type: 'label', label: 'recent files.', fontFamily: fonts.ZFB03 },
        ...ioStore.recentFiles
          .toReversed()
          .map<MenuListOption | undefined>((loc) => {
            if (!loc.name || !loc.path) return undefined;
            const fullpath = normalizeJoin(loc.path, loc.name);
            return {
              type: 'item',
              label: fullpath,
              title: fullpath,
              // fontFamily: fonts.ZFB03,
              icon: isSledgeProjectFile(fullpath) ? '/assets/icons/files/file_sledge.png' : '/assets/icons/files/image.png',
              disabled: loc.path === ioStore.savedLocation.path && loc.name === ioStore.savedLocation.name,
              onSelect: () => {
                openExistingProject(loc);
              },
            };
          })
          .filter((item): item is Exclude<typeof item, undefined> => item !== undefined),
      ];
    }

    return [];
  });

  // 20260913 myabe should make items into component (not array structure item) to make it simpler and easier to disable them??
  // from now on these menu are meant to be always shown and not be modify its state, So we should consider how to disable/enable them
  const FilesMenuItem = createMemo<TopMenuBarItemProps>(() => {
    return {
      label: 'Files.',
      action: () => {},
      menu: () =>
        [
          {
            type: 'item',
            label: 'new project.',
            icon: '/assets/icons/title_bar/addadd.png',
            onSelect: () => {
              openNewEditorWindow({ type: 'new', option: { ...globalConfig.default.canvasSize } });
            },
          },
          {
            type: 'item',
            label: 'open project.',
            icon: '/assets/icons/title_bar/open_folder.png',
            onSelect: () => {
              openProjectWithExplorer();
            },
          },
          ...(import.meta.env.DEV
            ? [
                {
                  type: 'item',
                  label: 'reload project.',
                  icon: '/assets/icons/title_bar/reload.png',
                  onSelect: async () => {
                    const confirmed = await dialog.confirm(`Sure to reload this project?
Unsaved changes will be discarded!`);
                    if (confirmed) {
                      const loc = ioStore.savedLocation;
                      if (!loc.path || !loc.name) {
                        await dialog.message('Failed to reload project. (invalid path)');
                        return;
                      }
                      const result = await loadProject({ type: 'path', option: { path: normalizeJoin(loc.path, loc.name) } });
                      if (result.ok) {
                        fitCanvasInVisibleArea();
                      } else {
                        await dialog.message(`Failed to reload project. (load failed)\n${result.error ?? 'unknown error'}`);
                        return;
                      }
                    }
                  },
                },
              ]
            : []),
          {
            type: 'item',
            label: 'from clipboard.',
            icon: '/assets/icons/title_bar/clipboard.png',
            onSelect: async () => {
              // clipboard data will loaded in new window, but ensure there's data
              const ensureData = await tryGetImageFromClipboard();
              if (!ensureData) {
                const confirmed = await dialog.confirm(`Current clipboard data may not be an loadable Image.\nOpen anyway?`, {
                  title: 'Open from clipboard',
                });
                if (!confirmed) return;
              }
              openNewProjectWithClipboard();
            },
          },
          { type: 'divider', label: 'recent' },
          ...recentFileItems(),
        ] as MenuListOption[],
    };
  });

  const ViewMenuItem = createMemo<TopMenuBarItemProps>(() => {
    return {
      label: 'View.',
      action: () => {},
      menu: () => [
        {
          type: 'label',
          label: 'canvas',
        },
        {
          label: 'ruler',
          type: 'item',
          icon: appearanceStore.ruler ? '/assets/icons/misc/check_8.png' : '/assets/icons/misc/empty.png',
          onSelect: () => {
            setAppearanceStore('ruler', (v) => !v);
          },
          retainAfterSelect: true,
        },
        {
          label: 'floating controller',
          type: 'item',
          icon: appearanceStore.floatingController ? '/assets/icons/misc/check_8.png' : '/assets/icons/misc/empty.png',
          onSelect: () => {
            setAppearanceStore('floatingController', (v) => !v);
          },
          retainAfterSelect: true,
        },
        { type: 'divider', label: 'tab' },
        {
          type: 'label',
          label: 'tab',
        },
        ...SECTION_TAB_CONTROLS.filter((control) => control.id !== 'performance' || globalConfig.debug.showPerformanceMonitor).map((control) => {
          const shown = isTabControlVisible(control.id);
          return {
            label: control.id,
            type: 'item',
            icon: shown ? '/assets/icons/misc/check_8.png' : '/assets/icons/misc/empty.png',
            title: control.id,
            onSelect: () => {
              // toggle Controls' visibility, not show/hide content
              toggleTabControlVisibility(control.id);
            },
            retainAfterSelect: true,
          } as MenuListOption;
        }),
        {
          type: 'item',
          label: 'reset to default.',
          onSelect: async () => {
            const sanitizedDefault = sanitizeAppearanceStore(createDefaultAppearanceStore());
            setAppearanceStore(reconcile(sanitizedDefault));
            await saveEditorStateImmediate(['appearanceStore']);
          },
          color: color.muted,
        },
      ],
    };
  });

  const EditMenuItem = createMemo<TopMenuBarItemProps>(() => {
    return {
      label: 'Edit.',
      action: () => {},
      menu: () => [
        {
          ...ContextMenuItems.BaseColorSelection,
          onSelect: () => openColorSelectionDialog(),
        },
        {
          type: 'label',
          label: getCurrentEditTarget(),
        },
        {
          ...ContextMenuItems.BaseCopy,
          onSelect: async () => await clipboardCopy(),
        },
        {
          ...ContextMenuItems.BaseCut,
          onSelect: async () => await clipboardCut(),
        },
        {
          ...ContextMenuItems.BasePaste,
          onSelect: async () => await clipboardPaste(),
        },
        { type: 'divider', label: 'canvas' },
        {
          type: 'label',
          label: 'canvas',
        },
        {
          type: 'item',
          label: 'flip horizontally.',
          icon: '/assets/icons/context_menu/flip_horizontal.png',
          onSelect: () => flipAllLayer({ flipX: true }),
        },
        {
          type: 'item',
          label: 'flip vertically.',
          icon: '/assets/icons/context_menu/flip_vertical.png',
          onSelect: () => flipAllLayer({ flipY: true }),
        },
        {
          type: 'item',
          label: 'rotate 90 (right).',
          icon: '/assets/icons/context_menu/canvas_rotate_clockwise.png',
          onSelect: () => rotateAllLayer('cw'),
        },
        {
          type: 'item',
          label: 'rotate 90 (left).',
          icon: '/assets/icons/context_menu/canvas_rotate_counterclockwise.png',
          onSelect: () => rotateAllLayer('ccw'),
        },
      ],
    };
  });

  const settingMenuItem: TopMenuBarItemProps = {
    label: 'SETTINGS.',
    action: () => {
      openWindow('settings');
    },
  };

  return (
    <div class={topMenuBarRoot}>
      <div class={menuListLeft}>
        {/* エディター領域の外なので modal の inert が届かない。ここで自前に落とす */}
        <TopMenuBarItem {...FilesMenuItem()} menuStyleOverride={{ 'max-width': '400px' }} disabled={isBusy()} />
        <TopMenuBarItem {...ViewMenuItem()} disabled={isBusy()} />
        <Show when={!ioStore.isInInitialLoading}>
          <TopMenuBarItem {...EditMenuItem()} disabled={isBusy()} />
        </Show>
      </div>

      <div class={menuListCanvasControls} ref={canvasControlsRef}>
        <Show when={!ioStore.isInInitialLoading}>
          <CanvasControlMenu />
        </Show>
      </div>

      <Show when={!ioStore.isInInitialLoading && isDecorated()}>
        <div class={saveSectionContainer}>
          <SaveSection />
        </div>
      </Show>

      <UpdateSection />

      <div class={menuListRight}>
        <div class={itemsContainer}>
          <TopMenuBarItem {...settingMenuItem} disabled={isBusy()} />
        </div>
      </div>
    </div>
  );
};

export default TopMenuBar;

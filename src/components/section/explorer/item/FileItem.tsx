import { css } from '@acab/ecsstatic';
import { color, Icon, MenuListOption } from '@sledge-pdm/ui';
import { Component, createMemo, Show } from 'solid-js';
import { isBusy } from '~/features/busy';
import { addImagesFromLocal, selectImage } from '~/features/images';
import { getFileExtensionInfo, isImportableFile, isOpenableFile } from '~/features/io/Extensions';
import { openExistingProject } from '~/features/io/window';
import { FileLocation } from '~/types/FileLocation';
import { showContextMenu } from '~/utils/contextMenu';
import { normalizeJoin } from '~/utils/FileUtils';
import { revealInFileBrowser } from '~/utils/NativeOpener';
import { DirEntry } from '~/utils/platform';

const fileItemContainer = css`
  display: flex;
  flex-direction: row;
  padding: 4px 4px;
  box-sizing: border-box;
  gap: 6px;
  overflow: hidden;
  align-items: center;
  cursor: pointer;

  opacity: 0.9;

  &:hover {
    background-color: var(--color-surface);
    color: var(--color-accent);
    opacity: 1;
  }
  &:hover > p {
    color: var(--color-accent);
  }
`;

const iconContainer = css`
  display: flex;
  flex-direction: column;
  width: 8px;
  height: 8px;
`;

const fileName = css`
  font-family: ZFB08, k12x8;
  font-size: 8px;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  width: 100%;
`;

const openIndicator = css`
  font-family: ZFB03;
  opacity: 0.5;
  align-self: flex-end;
`;

export interface FilesConfig {
  showOnlySledgeOpenable: boolean;
  twoColumns: boolean;
  pathEditMode: boolean;
}

const getIconForName = (name: string, isDirectory?: boolean) => {
  if (isDirectory) return '/assets/icons/files/folder.png';
  const info = getFileExtensionInfo(name);
  if (info?.project) return '/assets/icons/files/file_sledge.png';
  if (info?.image) return '/assets/icons/files/image.png';
  return '/assets/icons/files/file.png';
};

const FileItem: Component<{
  entry: DirEntry;
  location: FileLocation;
  title?: string;
  isMe: boolean;
  isPartOfMe: boolean;
  config: FilesConfig;
  // do show context menu after called if false returned
  onClick?: (entry: DirEntry) => boolean;
}> = (props) => {
  const contextMenuOptions = createMemo<MenuListOption[]>(() => {
    const opts: MenuListOption[] = [
      { type: 'label', label: props.entry.name },
      {
        type: 'item',
        icon: '/assets/icons/files/folder.png',
        label: 'show in explorer',
        onSelect: async () => {
          if (!props.location.path || !props.location.name) return;
          await revealInFileBrowser(normalizeJoin(props.location.path, props.location.name));
        },
      },
    ];

    if (props.entry.isFile) {
      if (isImportableFile(props.entry.name))
        opts.push({
          type: 'item',
          label: 'import to project',
          icon: '/assets/icons/files/image.png',
          onSelect: async () => {
            if (!props.location.path || !props.location.name) return;
            const added = await addImagesFromLocal(normalizeJoin(props.location.path, props.location.name));
            if (added[0]) selectImage(added[0].id);
          },
        });

      if (isOpenableFile(props.entry.name))
        opts.push({
          type: 'item',
          icon: '/assets/icons/files/file_sledge.png',
          label: 'open in new window',
          onSelect: async () => {
            await openExistingProject(props.location);
          },
        });
    }

    return opts;
  });

  return (
    <div
      title={props.title ?? props.entry.name}
      class={fileItemContainer}
      style={{
        width: props.config.twoColumns ? '50%' : '100%',
        'pointer-events': props.isMe ? 'none' : 'auto',
      }}
      onClick={(e) => {
        const consumed = props.onClick?.(props.entry);
        if (!consumed) {
          showContextMenu(contextMenuOptions(), e);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        // opening a project from here replaces what a running operation is reading.
        if (isBusy()) return;

        showContextMenu(contextMenuOptions(), e);
      }}
    >
      <div class={iconContainer}>
        <Icon
          src={getIconForName(props.entry.name, props.entry.isDirectory)}
          base={8}
          color={props.isMe || props.isPartOfMe ? color.active : undefined}
        />
      </div>
      <p
        class={fileName}
        style={{
          opacity: props.entry.isDirectory ? 0.8 : undefined,
          'text-decoration': props.entry.isDirectory ? 'underline' : 'none',
          color: props.isMe || props.isPartOfMe ? color.active : undefined,
        }}
      >
        {props.entry.name}
      </p>
      <Show when={props.isMe}>
        <p class={openIndicator}>(opened)</p>
      </Show>
    </div>
  );
};

export default FileItem;

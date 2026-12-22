import type { ImageItem } from '@sledge-pdm/engine';
import { MenuListOption } from '@sledge-pdm/ui';
import { showContextMenu } from '~/utils/contextMenu';
import { ContextMenuItems } from '~/utils/ContextMenuItems';
import { removeImage, updateImage } from './actions';
import { transferToCurrentLayer } from './transferActions';

export interface BuildImageContextMenuOptions {
  onHide?: () => void;
  onShow?: () => void;
}

const getImageLabel = (item: ImageItem): string => {
  let label = item.name ?? '[ unknown ]';
  if (!item.visible) label += ' (hidden)';
  return label;
};

export const buildImageContextMenu = (item: ImageItem, options?: BuildImageContextMenuOptions): Parameters<typeof showContextMenu>[0] => {
  const showHideItem: MenuListOption = item.visible
    ? {
        ...ContextMenuItems.BaseImageHide,
        onSelect: () => {
          updateImage(item.id, { visible: false }, { register: true, label: `hide image / ${item.name ?? item.id}` });
          options?.onHide?.();
        },
      }
    : {
        ...ContextMenuItems.BaseImageShow,
        onSelect: () => {
          updateImage(item.id, { visible: true }, { register: true, label: `show image / ${item.name ?? item.id}` });
          options?.onShow?.();
        },
      };

  return [
    { type: 'label', label: getImageLabel(item) },
    showHideItem,
    {
      ...ContextMenuItems.BaseTransfer,
      onSelect: () => transferToCurrentLayer(item.id, false),
    },
    {
      ...ContextMenuItems.BaseTransferRemove,
      onSelect: () => transferToCurrentLayer(item.id, true),
    },
    {
      ...ContextMenuItems.BaseRemove,
      label: 'Remove image',
      onSelect: () => removeImage(item.id),
    },
  ];
};

import type { ImageItem } from '@sledge-pdm/engine';
import { MenuListOption } from '@sledge-pdm/ui';
import { showContextMenu } from '~/utils/contextMenu';
import { ContextMenuItems } from '~/utils/ContextMenuItems';
import { hideImage, removeImage, showImage } from './actions';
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
          hideImage(item.id);
          options?.onHide?.();
        },
      }
    : {
        ...ContextMenuItems.BaseImageShow,
        onSelect: () => {
          showImage(item.id);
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

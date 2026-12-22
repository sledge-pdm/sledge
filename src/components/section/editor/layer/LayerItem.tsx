import { css } from '@acab/ecsstatic';
import { CleanupFn } from '@atlaskit/pragmatic-drag-and-drop/dist/types/internal-types';
import { draggable } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { Checkbox, clsx, color, Icon, Light } from '@sledge-pdm/ui';
import { Component, createEffect, createMemo, createSignal, onCleanup, onMount, Show } from 'solid-js';
import LayerPreview from '~/components/global/LayerPreview';
import { activeLayerId, layerIds, layerSelectionEnabled, layersRev, project, selectedLayerIds } from '~/engine';
import { isBusy } from '~/features/busy';
import { clipboardCut, isLayerCut } from '~/features/io/clipboard/ClipboardActions';
import { findLayerById, mergeToBelowLayer, reorderLayer, setActiveLayerId, setLayerProp, toggleLayerVisibility } from '~/features/layer';
import {
  clearLayersFromUser,
  deselectLayer,
  duplicateLayers,
  flipLayers,
  getSelectedLayers,
  removeLayersFromUser,
  selectLayer,
  summarizeLayerNames,
} from '~/features/layer/service';
import { logUserWarn } from '~/features/log';
import { flexRow } from '~/styles/styles';
import { showContextMenu } from '~/utils/contextMenu';
import { ContextMenuItems } from '~/utils/ContextMenuItems';

const root = css`
  width: 100%;
  position: relative;
`;

const activeBackground = css`
  position: absolute;
  top: 0;
  left: 0;
  bottom: 0;
  right: 0;
  pointer-events: none;
  z-index: -1;
`;

const content = css`
  display: flex;
  flex-direction: row;
  height: 40px;
  cursor: pointer;
`;

const handle = css`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 12px;
  background-color: var(--color-border);
`;

const spinner = css`
  display: flex;
  flex-direction: column;
  flex-grow: 1;
  align-items: center;
  justify-content: center;

  &:hover {
    background-color: #666;
  }
`;

const contentDisabled = css`
  opacity: 0.3;
`;

const contentCutFreezed = css`
  opacity: 0.5;
`;

const contentHighlighted = css`
  @keyframes layer-item-blink {
    0% {
      background-color: transparent;
    }
    50%,
    100% {
      background-color: rgba(255, 255, 0, 0.35);
    }
  }
  animation: layer-item-blink 0.2s ease-in-out 0s 2;
`;

const textContent = css`
  display: flex;
  flex-direction: column;
  width: 100%;
  flex-grow: 1;
  padding-left: 6px;
  padding-right: 24px;
  justify-content: center;
  gap: 1px;
  overflow: hidden;
  border-left: 1px solid var(--color-border);
`;

const indexStyle = css`
  white-space: nowrap;
  font-size: var(--text-sm);
  opacity: 0.3;
  margin-left: 2px;
  width: 16px;
`;

const typeStyle = css`
  white-space: nowrap;
  font-size: var(--text-sm);
  opacity: 0.75;
`;

const nameStyle = css`
  font-family: ZFB03B, k8x12;
  font-size: 16px;
  margin-left: 18px;
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
`;

const nameInput = css`
  outline: none;
  border: none;
  letter-spacing: 1px;
  border-bottom: 1px solid var(--color-on-background);
`;

const activeLight = css`
  position: absolute;
  align-self: center;
  right: 0px;
  margin: var(--spacing-sm) 0;
  margin-left: var(--spacing-sm);
  margin-right: var(--spacing-md);
`;

const selectCheckboxContainer = css`
  display: flex;
  position: absolute;
  top: 8px;
  right: 0px;
  opacity: 0.75;
  pointer-events: all;
`;

interface LayerItemProps {
  index: number;
  layerId: string;
}

const LayerItem: Component<LayerItemProps> = (props) => {
  let inputRef: HTMLInputElement | undefined;
  const layer = createMemo(() => {
    layersRev();
    return project.layers.get(props.layerId);
  });

  const [isNameChanging, setNameChanging] = createSignal(false);
  const [originalName, setOriginalName] = createSignal('');
  const [isHighlighted, setIsHighlighted] = createSignal(false);
  let activeRenameRevisionId: string | undefined;

  const onDetClicked = (e: MouseEvent) => {
    e.stopPropagation();
    if (e.shiftKey) {
      if (!project.layers.selectionEnabled) {
        project.layers.setSelected(true, new Set<string>([props.layerId]));
      } else {
        const updated = new Set(project.layers.selectedIds);
        if (updated.has(props.layerId)) updated.delete(props.layerId);
        else updated.add(props.layerId);
        project.layers.setSelected(true, updated);
      }
    }
    setActiveLayerId(props.layerId);
  };

  const onPreviewClicked = (e: MouseEvent) => {
    e.stopPropagation();
    const current = project.layers.get(props.layerId);
    if (!current) return;
    setLayerProp(props.layerId, 'visible', !current.visible);
  };

  const handlePointerDown = (e: PointerEvent) => {
    if (inputRef && !inputRef.contains(e.target as Node)) {
      activeRenameRevisionId = undefined;
      setNameChanging(false);
    }
  };

  // レイヤー移動時のハイライト効果
  const highlightLayer = () => {
    setIsHighlighted(true);
    setTimeout(() => setIsHighlighted(false), 400);
  };

  const handleMoveUp = (e: MouseEvent) => {
    e.stopPropagation();
    reorderLayer(props.index, props.index - 1);
    highlightLayer();
  };

  const handleMoveDown = (e: MouseEvent) => {
    e.stopPropagation();
    reorderLayer(props.index, props.index + 1);
    highlightLayer();
  };

  createEffect(() => {
    if (!isNameChanging()) return;
    window.addEventListener('pointerdown', handlePointerDown);
    onCleanup(() => {
      window.removeEventListener('pointerdown', handlePointerDown);
    });
  });

  const isActive = () => activeLayerId() === props.layerId;
  const isSelectionMode = () => layerSelectionEnabled() && selectedLayerIds().size > 0;
  const contextTargets = () => (isSelectionMode() ? undefined : [props.layerId]);
  const resolvedContextTargets = () => contextTargets() ?? getSelectedLayers();
  const contextMenuLabel = () => {
    const targets = resolvedContextTargets();
    if (targets.length === 0) return layer()?.name ?? '';
    if (targets.length === 1) return findLayerById(targets[0])?.name ?? targets[0];
    return `${targets.length} layers: ${summarizeLayerNames(targets)}`;
  };

  let itemEl: HTMLDivElement | undefined;

  let cleanDraggable: CleanupFn | undefined;
  onMount(() => {
    if (!itemEl) return;
    cleanDraggable = draggable({
      element: itemEl,
      getInitialData: () => ({ type: 'layer', id: props.layerId }),
    });
  });
  onCleanup(() => cleanDraggable?.());

  const setLayerName = (layerId: string, newName: string) => {
    if (!newName || newName.trim() === '') {
      logUserWarn('Layer name cannot be empty', { label: 'LayerItem' });
      return false;
    }
    const revId = setLayerProp(layerId, 'name', newName, {
      register: true,
      replaceRevisionId: activeRenameRevisionId,
    });
    if (revId) activeRenameRevisionId = revId;
    return true;
  };

  return (
    <Show when={layer()}>
      {(current) => (
        <div class={root} ref={(el) => (itemEl = el)} data-layer-id={props.layerId}>
          <div
            class={activeBackground}
            style={{
              'background-color': isActive() ? color.active : color.surface,
              opacity: isActive() ? 0.15 : 1.0,
            }}
          ></div>
          <div
            class={clsx(
              content,
              !current().visible && contentDisabled,
              isLayerCut(props.layerId) && contentCutFreezed,
              isHighlighted() && contentHighlighted
            )}
            onClick={onDetClicked}
            onContextMenu={async (e) => {
              e.preventDefault();
              e.stopImmediatePropagation();
              // every item on this menu edits the project; none are offered while an operation holds the window.
              if (isBusy()) return;

              const layerId = props.layerId;
              const targetLayers = contextTargets();
              showContextMenu(
                [
                  { type: 'label', label: contextMenuLabel() },
                  { ...ContextMenuItems.BaseCut, onSelect: async () => await clipboardCut(undefined, resolvedContextTargets()) },
                  { ...ContextMenuItems.BaseDuplicate, onSelect: () => duplicateLayers(targetLayers) },
                  { ...ContextMenuItems.BaseMergeDown, onSelect: () => mergeToBelowLayer(layerId) },
                  { ...ContextMenuItems.BaseClear, onSelect: async () => await clearLayersFromUser(targetLayers) },
                  { ...ContextMenuItems.BaseRemove, onSelect: async () => await removeLayersFromUser(targetLayers) },
                  {
                    ...(findLayerById(props.layerId)?.visible ? ContextMenuItems.BaseImageHide : ContextMenuItems.BaseImageShow),
                    onSelect: () => toggleLayerVisibility(targetLayers),
                  },
                  {
                    type: 'item',
                    label: 'flip horizontally.',
                    icon: '/assets/icons/context_menu/flip_horizontal.png',
                    onSelect: () => {
                      flipLayers(targetLayers, { flipX: true });
                    },
                  },
                  {
                    type: 'item',
                    label: 'flip vertically.',
                    icon: '/assets/icons/context_menu/flip_vertical.png',
                    onSelect: () => {
                      flipLayers(targetLayers, { flipY: true });
                    },
                  },
                ],
                e
              );
            }}
          >
            <div
              class={handle}
              style={{
                'pointer-events': current().visible ? 'auto' : 'none',
              }}
            >
              <div class={spinner} onClick={handleMoveUp}>
                <Icon src='/assets/icons/misc/triangle_7.png' base={7} color={color.surface} transform='rotate(180deg)' />
              </div>
              <div class={spinner} onClick={handleMoveDown}>
                <Icon src='/assets/icons/misc/triangle_7.png' base={7} color={color.surface} />
              </div>
            </div>
            <Show when={layerSelectionEnabled()}>
              <div
                class={selectCheckboxContainer}
                onClick={(e) => {
                  e.stopPropagation();
                }}
              >
                <Checkbox
                  checked={selectedLayerIds().has(props.layerId)}
                  onChange={(e) => {
                    if (e) selectLayer(props.layerId);
                    else deselectLayer(props.layerId);
                  }}
                />
              </div>
            </Show>
            <LayerPreview
              layerId={props.layerId}
              onClick={onPreviewClicked}
              sizingMode='height-based'
              referenceSize={40}
              maxWidth={80}
              fitMode='cover'
            />
            <div
              class={textContent}
              style={{
                'pointer-events': current().visible ? 'auto' : 'none',
              }}
            >
              <div class={flexRow}>
                <p class={indexStyle}>{layerIds().length - props.index}.</p>
                <p class={typeStyle}>
                  {current().blendMode}. {Math.ceil(current().opacity * 100)}%{current().visible ? '' : ` (inactive)`}
                </p>
              </div>
              {isNameChanging() ? (
                <input
                  ref={(ref) => (inputRef = ref)}
                  class={clsx(nameStyle, nameInput)}
                  value={current().name}
                  onInput={(e) => {
                    setLayerName(props.layerId, e.target.value);
                  }}
                  onBlur={(e) => {
                    const result = setLayerName(props.layerId, e.currentTarget.value);
                    if (!result) setLayerName(props.layerId, originalName());
                    activeRenameRevisionId = undefined;
                    setNameChanging(false);
                    e.target.selectionStart = 0;
                    e.target.selectionEnd = e.target.value.length;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const result = setLayerName(props.layerId, e.currentTarget.value);
                      if (!result) setLayerName(props.layerId, originalName());
                      activeRenameRevisionId = undefined;
                      setNameChanging(false);
                    }
                  }}
                />
              ) : (
                <p
                  class={nameStyle}
                  ondblclick={() => {
                    activeRenameRevisionId = undefined;
                    setNameChanging(true);
                    setOriginalName(current().name);
                    inputRef?.focus();
                  }}
                  title={current().name}
                >
                  {current().name}
                </p>
              )}
            </div>
            <Show when={!layerSelectionEnabled()}>
              <Light class={activeLight} on={isActive()} />
            </Show>
          </div>
        </div>
      )}
    </Show>
  );
};

export default LayerItem;

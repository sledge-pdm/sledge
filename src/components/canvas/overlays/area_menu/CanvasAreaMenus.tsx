import { css } from '@acab/ecsstatic';
import type { Rect2D, Vec2 } from '@sledge-pdm/engine';
import { color, Icon } from '@sledge-pdm/ui';
import { Accessor, Component, createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { coordinateTransform } from '~/features/canvas/transform/UnifiedCoordinateTransform';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { selectionManager } from '~/features/selection/SelectionManager';
import { cancelMove, cancelSelection, commitMove, convertSelectionToImage, deleteSelectedArea } from '~/features/selection/service';
import { interactStore } from '~/stores/EditorStores';
import { CanvasPos } from '~/types/CoordinateTypes';

const container = css`
  display: flex;
  flex-direction: row;
  border: 1px solid var(--color-on-background);
  background-color: var(--color-surface);
  pointer-events: all;
  z-index: var(--zindex-canvas-overlay);
`;

const itemStyle = css`
  display: flex;
  flex-direction: row;
  box-sizing: content-box;
  align-items: center;
  pointer-events: all;
  cursor: pointer;
  padding: 6px;
  gap: 6px;
  background-color: var(--color-surface);
  z-index: var(--zindex-canvas-overlay);
  &:hover {
    filter: brightness(0.85);
  }
`;

const divider = css`
  display: flex;
  flex-direction: row;
  width: 1px;
  margin-top: 4px;
  margin-bottom: 4px;
  box-sizing: content-box;
  background-color: var(--color-muted);
`;

interface AreaMenuItemConfig {
  src: string;
  label?: string;
  title?: string;
  onClick: () => void;
}

const MenuItems: Component<{ items: readonly AreaMenuItemConfig[] }> = (props) => (
  <For each={props.items}>
    {(entry, index) => (
      <>
        <Show when={index() > 0}>
          <div class={divider} />
        </Show>
        <div
          class={itemStyle}
          onClick={(e) => {
            e.stopPropagation();
            e.stopImmediatePropagation();
            entry.onClick();
          }}
          title={entry.title}
        >
          <Icon src={entry.src} color={color.onBackground} base={10} />
          <Show when={entry.label}>
            <p>{entry.label}</p>
          </Show>
        </div>
      </>
    )}
  </For>
);

interface AnchoredCanvasMenuProps {
  active: Accessor<boolean>;
  getRect: () => { bounds: Rect2D; offset: Vec2 } | undefined;
  subscribe: (onUpdate: () => void) => () => void;
  outerHost: Accessor<HTMLElement | undefined>;
  items: readonly AreaMenuItemConfig[];
}

const AnchoredCanvasMenu: Component<AnchoredCanvasMenuProps> = (props) => {
  let containerRef: HTMLDivElement | undefined;
  let sectionsBetweenAreaRef: HTMLElement | null = null;

  const [menuPos, setMenuPos] = createSignal<Vec2>({ x: 0, y: 0 });
  const [outerPos, setOuterPos] = createSignal<Vec2 | undefined>(undefined);

  const updateMenuPos = () => {
    if (!props.active() || !containerRef) {
      setOuterPos(undefined);
      return;
    }
    const rectInfo = props.getRect();
    if (!rectInfo) {
      setOuterPos(undefined);
      return;
    }

    const { bounds, offset } = rectInfo;
    const left = bounds.x + offset.x;
    const top = bounds.y + offset.y;
    const right = left + bounds.width;
    const bottom = top + bounds.height;

    const rightBottomOnScreen = coordinateTransform.canvasToWindowForOverlay(
      CanvasPos.create(interactStore.horizontalFlipped ? left : right, interactStore.verticalFlipped ? top : bottom)
    );
    const containerWidth = containerRef.offsetWidth;
    const containerHeight = containerRef.offsetHeight;
    const anchor = { x: rightBottomOnScreen.x - containerWidth, y: rightBottomOnScreen.y };
    setMenuPos(anchor);

    const areaEl = sectionsBetweenAreaRef ?? document.getElementById('sections-between-area');
    const canvasAreaRect = coordinateTransform.getCanvasAreaRect();
    if (!areaEl || !canvasAreaRect) {
      setOuterPos(undefined);
      return;
    }

    // Compute viewport top-left of the rotated container directly from anchor & transform-origin (100% 0)
    // to avoid reading stale DOM layout or forcing an extra layout reflow.
    const rad = (interactStore.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const pivotX = canvasAreaRect.left + anchor.x + containerWidth;
    const pivotY = canvasAreaRect.top + anchor.y;
    const dx0 = -containerWidth;
    const dy0 = 4;
    const dy1 = containerHeight + 4;
    const minX = pivotX + Math.min(dx0 * cos - dy0 * sin, -dy0 * sin, dx0 * cos - dy1 * sin, -dy1 * sin);
    const minY = pivotY + Math.min(dx0 * sin + dy0 * cos, dy0 * cos, dx0 * sin + dy1 * cos, dy1 * cos);

    const areaRect = areaEl.getBoundingClientRect();
    const outerMargin = 8;
    const clampedX = Math.max(areaRect.left + outerMargin, Math.min(minX, areaRect.right - containerWidth - outerMargin));
    const clampedY = Math.max(areaRect.top + outerMargin, Math.min(minY, areaRect.bottom - containerHeight - outerMargin));

    if (clampedX !== minX || clampedY !== minY) {
      setOuterPos({ x: clampedX - areaRect.left, y: clampedY - areaRect.top });
    } else {
      setOuterPos(undefined);
    }
  };

  onMount(() => {
    const unsubscribe = props.subscribe(updateMenuPos);
    const observer = new ResizeObserver(() => updateMenuPos());
    sectionsBetweenAreaRef = document.getElementById('sections-between-area');
    if (sectionsBetweenAreaRef) {
      observer.observe(sectionsBetweenAreaRef);
    }
    updateMenuPos();

    onCleanup(() => {
      unsubscribe();
      observer.disconnect();
    });
  });

  createEffect(() => {
    props.active();
    interactStore.zoom;
    interactStore.rotation;
    interactStore.horizontalFlipped;
    interactStore.verticalFlipped;
    interactStore.offset.x;
    interactStore.offset.y;
    interactStore.offsetOrigin.x;
    interactStore.offsetOrigin.y;
    updateMenuPos();
  });

  const onCanvasVisibility = createMemo(() => {
    if (!props.active()) return 'collapse';
    if (outerPos() !== undefined) return 'collapse';
    if (interactStore.isCanvasSizeFrameMode) return 'collapse';
    return 'visible';
  });

  const outerVisibility = createMemo(() => {
    if (!props.active()) return 'collapse';
    if (outerPos() === undefined) return 'collapse';
    if (interactStore.isCanvasSizeFrameMode) return 'collapse';
    return 'visible';
  });

  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: `${menuPos().x}px`,
          top: `${menuPos().y}px`,
          visibility: onCanvasVisibility(),
          'pointer-events': 'all',
          'transform-origin': '100% 0',
          transform: `rotate(${interactStore.rotation}deg) translate3d(0px, 4px, 0px)`,
          'z-index': 'var(--zindex-canvas-overlay)',
          'will-change': 'transform',
        }}
      >
        <div ref={containerRef} class={container}>
          <MenuItems items={props.items} />
        </div>
      </div>

      <Show when={props.outerHost()}>
        {(host) => (
          <Portal mount={host()}>
            <div
              style={{
                position: 'absolute',
                left: `${outerPos()?.x ?? 0}px`,
                top: `${outerPos()?.y ?? 0}px`,
                opacity: 0.8,
                'pointer-events': 'all',
                'z-index': 'var(--zindex-canvas-overlay)',
                visibility: outerVisibility(),
              }}
            >
              <div class={container}>
                <MenuItems items={props.items} />
              </div>
            </div>
          </Portal>
        )}
      </Show>
    </>
  );
};

const SELECTION_MENU_ITEMS: readonly AreaMenuItemConfig[] = [
  {
    src: '/assets/icons/selection/cancel_10.png',
    label: 'cancel.',
    title: 'cancel.',
    onClick: () => cancelSelection(),
  },
  {
    src: '/assets/icons/selection/to_image_10.png',
    title: 'copy to image.',
    onClick: () => {
      void convertSelectionToImage(true);
    },
  },
  {
    src: '/assets/icons/selection/delete_10.png',
    title: 'delete.',
    onClick: () => deleteSelectedArea(),
  },
];

const FLOATING_MENU_ITEMS: readonly AreaMenuItemConfig[] = [
  {
    src: '/assets/icons/selection/commit_10.png',
    label: 'commit.',
    title: 'commit.',
    onClick: () => commitMove(),
  },
  {
    src: '/assets/icons/selection/cancel_10.png',
    label: 'cancel.',
    title: 'cancel.',
    onClick: () => cancelMove(),
  },
];

export const SelectionAreaMenu: Component<{ outerHost: Accessor<HTMLElement | undefined> }> = (props) => {
  const [hasFront, setHasFront] = createSignal(Boolean(selectionManager.getFront()));

  return (
    <AnchoredCanvasMenu
      active={() => selectionManager.hasSelection() && !hasFront()}
      getRect={() => {
        const bounds = selectionManager.getBounds();
        return bounds ? { bounds, offset: selectionManager.getOffset() } : undefined;
      }}
      subscribe={(onUpdate) =>
        selectionManager.subscribe((e) => {
          setHasFront(Boolean(selectionManager.getFront()));
          if (e.type !== 'front') onUpdate();
        })
      }
      outerHost={props.outerHost}
      items={SELECTION_MENU_ITEMS}
    />
  );
};

export const FloatingAreaMenu: Component<{ outerHost: Accessor<HTMLElement | undefined> }> = (props) => (
  <AnchoredCanvasMenu
    active={() => floatingMoveManager.isMoving()}
    getRect={() => {
      const bounds = floatingMoveManager.getFloatingBounds();
      const offset = floatingMoveManager.getOffset();
      return bounds && offset ? { bounds, offset } : undefined;
    }}
    subscribe={(onUpdate) => floatingMoveManager.subscribe(onUpdate)}
    outerHost={props.outerHost}
    items={FLOATING_MENU_ITEMS}
  />
);

import { css } from '@acab/ecsstatic';
import { type ImageItem } from '@sledge-pdm/engine';
import { clsx, color, Icon } from '@sledge-pdm/ui';
import { Component, createEffect, createMemo, onCleanup, onMount } from 'solid-js';
import { FrameHandles, FrameRect, OnCanvasFrameInteract } from '~/components/canvas/overlays/OnCanvasFrameInteract';
import { project } from '~/engine';
import { isBusy } from '~/features/busy';
import { buildImageContextMenu, cloneImageItem, selectImage, updateImage, useImageBlobUrl } from '~/features/images';
import { interactStore } from '~/stores/EditorStores';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { showContextMenu } from '~/utils/contextMenu';

const imageRoot = css`
  position: absolute;
  top: 0;
  left: 0;
  margin: 0;
  padding: 0;
  pointer-events: none;
  touch-action: none;
  z-index: var(--zindex-image-pool-image);
  transform-origin: 0 0;
  outline: none;
  box-sizing: border-box;
`;

const imageContainer = css`
  position: relative;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  z-index: var(--zindex-image-pool-image);
  image-rendering: pixelated;
  overflow: hidden;
  transform-origin: center center;
`;

const overlay = css`
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
`;

const svgRoot = css`
  position: absolute;
  top: 0;
  left: 0;
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
`;

const CanvasImage: Component<{ item: ImageItem; index: number }> = ({ item, index }) => {
  let containerRef: HTMLDivElement;
  let svgRef: SVGSVGElement;
  let itemInteract: OnCanvasFrameInteract | undefined;

  const imageSrc = useImageBlobUrl(() => item.id);

  const viewWidth = createMemo(() => Math.abs(item.base.width * item.transform.scaleX));
  const viewHeight = createMemo(() => Math.abs(item.base.height * item.transform.scaleY));

  let itemOnDragStart: ImageItem | undefined;
  let activeRevisionId: string | undefined;

  onMount(() => {
    containerRef.style.willChange = 'transform';
    containerRef.style.backfaceVisibility = 'hidden';

    itemInteract = new OnCanvasFrameInteract(
      svgRef,
      () => ({
        x: item.transform.x,
        y: item.transform.y,
        width: viewWidth(),
        height: viewHeight(),
        rotation: item.transform.rotation,
      }),
      {
        keepAspect: interactStore.imagePreserveAspectRatio ? 'always' : 'shift',
        snapToPixel: false,
        allowInvert: true,
        sessionLabel: 'image transform',
        onStart: (_startRect: FrameRect) => {
          itemOnDragStart = cloneImageItem(item);
          activeRevisionId = undefined;
        },
        onChange: (r: FrameRect) => {
          const newScaleX = Math.abs(r.width / item.base.width);
          const newScaleY = Math.abs(r.height / item.base.height);
          let flipX = itemOnDragStart?.transform.flipX ?? false;
          let flipY = itemOnDragStart?.transform.flipY ?? false;
          if (r.width < 0) {
            r.width = Math.abs(r.width);
            r.x -= r.width;
            flipX = !itemOnDragStart?.transform.flipX;
          }
          if (r.height < 0) {
            r.height = Math.abs(r.height);
            r.y -= r.height;
            flipY = !itemOnDragStart?.transform.flipY;
          }
          const newTransform = {
            x: r.x,
            y: r.y,
            rotation: r.rotation,
            scaleX: newScaleX,
            scaleY: newScaleY,
            flipX,
            flipY,
          };
          const revId = updateImage(
            item.id,
            { transform: newTransform },
            {
              register: true,
              replaceRevisionId: activeRevisionId,
              label: `update image / ${item.name ?? item.id}`,
            }
          );
          if (revId) {
            activeRevisionId = revId;
          }
        },
        onCommit: (_startRect, _endRect, _e) => {
          itemOnDragStart = undefined;
          activeRevisionId = undefined;
        },
        onCancel: (_start, _e) => {
          if (activeRevisionId && project.history.currentId === activeRevisionId && project.history.canUndo) {
            project.history.undo();
          } else if (itemOnDragStart) {
            updateImage(item.id, { transform: itemOnDragStart.transform }, { register: false });
          }
          itemOnDragStart = undefined;
          activeRevisionId = undefined;
        },
      }
    );
    itemInteract.setInteractListeners();

    const canvasArea = document.getElementById('canvas-area');

    const handleImageSelection = (e: MouseEvent) => {
      if (!canvasArea?.contains(e.target as HTMLElement)) return;
      if (containerRef && !containerRef.contains(e.target as HTMLElement)) {
        if (projectStore.images.selectedId === item.id) {
          selectImage(undefined);
        }
      } else {
        selectImage(item.id);
      }
    };

    document.addEventListener('click', handleImageSelection);

    onCleanup(() => {
      document.removeEventListener('click', handleImageSelection);
      itemInteract?.removeInteractListeners();
    });
  });

  createEffect(() => {
    const preserveAspectRatio = interactStore.imagePreserveAspectRatio;
    itemInteract?.setOptions({ keepAspect: preserveAspectRatio ? 'always' : 'shift' });
  });

  const handleContextMenu = (e: PointerEvent | MouseEvent) => {
    e.preventDefault();
    if (isBusy()) return;
    e.stopPropagation();
    e.stopImmediatePropagation();
    selectImage(item.id);
    showContextMenu(
      buildImageContextMenu(item, {
        onHide: () => selectImage(undefined),
        onShow: () => selectImage(item.id),
      }),
      e
    );
  };

  return (
    <div
      class={imageRoot}
      id={item.id}
      ref={(el) => (containerRef = el)}
      style={{
        display: item.visible || projectStore.images.selectedId === item.id ? 'flex' : 'none',
        width: `${viewWidth()}px`,
        height: `${viewHeight()}px`,
        transform: `translate(${item.transform.x}px, ${item.transform.y}px)`,
        cursor: projectStore.images.selectedId === item.id ? 'all-scroll' : undefined,
      }}
      tabIndex={index}
      onClick={(e) => {
        e.currentTarget.focus();
      }}
      onContextMenu={handleContextMenu}
    >
      <div
        class={imageContainer}
        style={{
          transform: `rotate(${item.transform.rotation}deg)`,
        }}
      >
        <img
          src={imageSrc()}
          width={item.base.width}
          height={item.base.height}
          class={overlay}
          style={{
            'pointer-events': 'none',
            'touch-action': 'none',
            'image-rendering': 'pixelated',
            'transform-origin': 'center center',
            scale: `${item.transform.flipX ? -1 : 1} ${item.transform.flipY ? -1 : 1}`,
            opacity: item.visible ? 1 : projectStore.images.selectedId === item.id ? 0.5 : 0,
          }}
        />
      </div>
      <svg
        xmlns='http://www.w3.org/2000/svg'
        ref={(el) => (svgRef = el)}
        class={svgRoot}
        style={{
          'z-index': 'var(--zindex-image-pool-control)',
          'transform-origin': '50% 50%',
          transform: `rotate(${item.transform.rotation}deg)`,
        }}
      >
        <rect class={clsx('drag-surface', overlay)} fill={'transparent'} pointer-events={'all'} style={{ cursor: 'move' }} />
        <rect
          class={clsx('border-rect', overlay)}
          fill='none'
          stroke-opacity={projectStore.images.selectedId === item.id ? 1 : 0.15}
          stroke={color.selectionBorder}
          stroke-width={1 / interactStore.zoom}
          vector-effect={'non-scaling-stroke'}
          pointer-events={'none'}
        />

        <FrameHandles
          edge
          corner
          rotate
          size={8 / interactStore.zoom}
          visible={projectStore.images.selectedId === item.id}
          elementProps={{
            stroke: 'black',
            fill: 'white',
            'stroke-width': `${1 / interactStore.zoom}px`,
          }}
        />
      </svg>

      <div
        class={overlay}
        style={{
          transform: `rotate(${item.transform.rotation}deg)`,
          'z-index': 'var(--zindex-image-pool-control)',
        }}
      >
        <div
          onClick={handleContextMenu}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            'transform-origin': '0 0',
            transform: `scale(${1 / interactStore.zoom}) translate(8px, 8px) `,
            opacity: projectStore.images.selectedId === item.id ? 1 : 0.5,
            'pointer-events': 'all',
            cursor: 'pointer',
          }}
        >
          <Icon src={'/assets/icons/actions/image.png'} base={8} scale={2} color={'#808080'} hoverColor={color.accent} />
        </div>
      </div>
    </div>
  );
};

export default CanvasImage;

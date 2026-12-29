import { css } from '@acab/ecsstatic';
import { type ImageItem } from '@sledge-pdm/engine';
import { clsx, color, Icon } from '@sledge-pdm/ui';
import { Component, createEffect, createMemo, onCleanup, onMount, Show } from 'solid-js';
import { FrameHandles, FrameRect, normalizeFrameRect, OnCanvasFrameInteract } from '~/components/canvas/overlays/OnCanvasFrameInteract';
import { imagesRev, project, selectedImageId } from '~/engine';
import { isBusy } from '~/features/busy';
import { coordinateTransform } from '~/features/canvas/transform/UnifiedCoordinateTransform';
import { buildImageContextMenu, cloneImageItem, selectImage, updateImage, useImageBlobUrl } from '~/features/images';
import { interactStore } from '~/stores/EditorStores';
import { showContextMenu } from '~/utils/contextMenu';

const imageRoot = css`
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  overflow: visible;
  pointer-events: all;
  z-index: var(--zindex-canvas-image);
`;

const imageContainer = css`
  position: absolute;
  display: flex;
  top: 0;
  left: 0;
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: all;
`;

const overlay = css`
  position: absolute;
  top: 0;
  left: 0;
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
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

const CanvasImage: Component<{ imageId: string; index: number }> = (props) => {
  let svgRef: SVGSVGElement | undefined;
  let itemInteract: OnCanvasFrameInteract | undefined;

  const item = createMemo<ImageItem | undefined>(() => {
    imagesRev();
    return project.images.get(props.imageId);
  });

  const isSelected = () => selectedImageId() === props.imageId;
  const imageSrc = useImageBlobUrl(() => props.imageId);

  const viewWidth = createMemo(() => {
    const current = item();
    return current ? Math.abs(current.base.width * current.transform.scaleX) : 0;
  });
  const viewHeight = createMemo(() => {
    const current = item();
    return current ? Math.abs(current.base.height * current.transform.scaleY) : 0;
  });

  const screenFrame = createMemo(() => {
    const current = item();
    if (!current) return undefined;
    const zoom = Math.max(interactStore.zoom, 1e-6);
    // Apply canvas orientation while keeping element coordinates in screen pixels (1:1 scale)
    // so borders, handles, and menu icons stay crisp without inverse-zoom scaling.
    const matrix = coordinateTransform
      .getTransformMatrix()
      .translate(current.transform.x, current.transform.y)
      .scale(1 / zoom);
    return {
      width: viewWidth() * zoom,
      height: viewHeight() * zoom,
      transform: matrix.toString(),
    };
  });

  let itemOnDragStart: ImageItem | undefined;
  let activeRevisionId: string | undefined;

  onMount(() => {
    if (!svgRef) return;

    itemInteract = new OnCanvasFrameInteract(
      svgRef,
      () => {
        const current = item();
        return {
          x: current?.transform.x ?? 0,
          y: current?.transform.y ?? 0,
          width: viewWidth(),
          height: viewHeight(),
          rotation: current?.transform.rotation ?? 0,
        };
      },
      {
        keepAspect: interactStore.imagePreserveAspectRatio ? 'always' : 'shift',
        snapToPixel: false,
        allowInvert: true,
        onStart: (_startRect: FrameRect) => {
          const current = project.images.get(props.imageId);
          itemOnDragStart = current ? cloneImageItem(current) : undefined;
          activeRevisionId = undefined;
        },
        onChange: (r: FrameRect) => {
          const current = project.images.get(props.imageId);
          if (!current) return;
          const { rect, flippedX, flippedY } = normalizeFrameRect(r);
          const newTransform = {
            x: rect.x,
            y: rect.y,
            rotation: rect.rotation,
            scaleX: rect.width / current.base.width,
            scaleY: rect.height / current.base.height,
            flipX: flippedX ? !itemOnDragStart?.transform.flipX : (itemOnDragStart?.transform.flipX ?? false),
            flipY: flippedY ? !itemOnDragStart?.transform.flipY : (itemOnDragStart?.transform.flipY ?? false),
          };
          const revId = updateImage(
            current.id,
            { transform: newTransform },
            {
              register: true,
              replaceRevisionId: activeRevisionId,
              label: `update image / ${current.name ?? current.id}`,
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
          const discarded = activeRevisionId ? project.history.discardCurrentRevision(activeRevisionId) : false;
          if (!discarded && itemOnDragStart) {
            updateImage(props.imageId, { transform: itemOnDragStart.transform }, { register: false });
          }
          itemOnDragStart = undefined;
          activeRevisionId = undefined;
        },
      }
    );
    itemInteract.setInteractListeners();

    onCleanup(() => {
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
    const current = project.images.get(props.imageId);
    if (!current) return;
    e.stopPropagation();
    e.stopImmediatePropagation();
    selectImage(current.id);
    showContextMenu(
      buildImageContextMenu(current, {
        onHide: () => selectImage(undefined),
        onShow: () => selectImage(current.id),
      }),
      e
    );
  };

  return (
    <Show when={item()}>
      {(current) => (
        <div
          class={imageRoot}
          id={props.imageId}
          style={{
            display: current().visible || isSelected() ? 'flex' : 'none',
            width: `${screenFrame()!.width}px`,
            height: `${screenFrame()!.height}px`,
            transform: screenFrame()!.transform,
            cursor: isSelected() ? 'all-scroll' : undefined,
          }}
          tabIndex={props.index}
          onClick={(e) => {
            e.stopPropagation();
            selectImage(props.imageId);
            e.currentTarget.focus();
          }}
          onContextMenu={handleContextMenu}
        >
          <div
            class={imageContainer}
            style={{
              transform: `rotate(${current().transform.rotation}deg)`,
            }}
          >
            <img
              src={imageSrc()}
              width={current().base.width}
              height={current().base.height}
              class={overlay}
              style={{
                'pointer-events': 'none',
                'touch-action': 'none',
                'image-rendering': 'pixelated',
                'transform-origin': 'center center',
                scale: `${current().transform.flipX ? -1 : 1} ${current().transform.flipY ? -1 : 1}`,
                opacity: current().visible ? current().opacity : isSelected() ? 0.5 : 0,
              }}
            />
          </div>
          <svg
            xmlns='http://www.w3.org/2000/svg'
            ref={(el) => (svgRef = el)}
            class={svgRoot}
            style={{
              'z-index': 'var(--zindex-canvas-image-control)',
              'transform-origin': '50% 50%',
              transform: `rotate(${current().transform.rotation}deg)`,
            }}
          >
            <rect
              class={clsx('drag-surface', overlay)}
              fill={'transparent'}
              pointer-events={'all'}
              style={{ cursor: 'move', 'pointer-events': 'all' }}
            />
            <rect
              class={clsx('border-rect', overlay)}
              fill='none'
              stroke-opacity={isSelected() ? 1 : 0.15}
              stroke={color.selectionBorder}
              stroke-width={1}
              vector-effect={'non-scaling-stroke'}
              pointer-events='none'
            />

            <FrameHandles
              edge
              corner
              rotate
              size={8}
              visible={isSelected()}
              elementProps={{
                stroke: 'black',
                fill: 'white',
                'stroke-width': '1px',
              }}
            />
          </svg>

          <div
            class={overlay}
            style={{
              transform: `rotate(${current().transform.rotation}deg)`,
              'z-index': 'var(--zindex-canvas-image-control)',
            }}
          >
            <div
              onClick={handleContextMenu}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                transform: 'translate(8px, 8px)',
                opacity: isSelected() ? 1 : 0.5,
                'pointer-events': 'all',
                cursor: 'pointer',
              }}
            >
              <Icon src={'/assets/icons/actions/image.png'} base={8} scale={2} color={'#808080'} hoverColor={color.accent} />
            </div>
          </div>
        </div>
      )}
    </Show>
  );
};

export default CanvasImage;

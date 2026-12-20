import { css } from '@acab/ecsstatic';
import { clsx, ImagePoolEntry, ProjectStateV3 } from '@sledge-pdm/core';
import { color, Icon } from '@sledge-pdm/ui';
import { Component, createEffect, createMemo, onCleanup, onMount } from 'solid-js';
import { FrameHandles, FrameRect, OnCanvasFrameInteract } from '~/components/canvas/overlays/OnCanvasFrameInteract';
import { projectSession } from '~/engine';
import { isBusy } from '~/features/busy';
import { cloneEntry, registerEntryUpdate, selectEntry, updateEntryPartial } from '~/features/image_pool';
import { buildImagePoolEntryContextMenu } from '~/features/image_pool/contextMenu';
import { useImageBlobUrl } from '~/features/image_pool/useWebpBlobUrl';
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

const Image: Component<{ entry: ImagePoolEntry; index: number }> = ({ entry, index }) => {
  let containerRef: HTMLDivElement;
  let svgRef: SVGSVGElement;
  let entryInteract: OnCanvasFrameInteract | undefined;

  const imageSrc = useImageBlobUrl(() => entry.id);

  const viewWidth = createMemo(() => Math.abs(entry.base.width * entry.transform.scaleX));
  const viewHeight = createMemo(() => Math.abs(entry.base.height * entry.transform.scaleY));

  let entryOnDragStart: ImagePoolEntry | undefined;
  let baselineOnDragStart: ProjectStateV3 | undefined;

  onMount(() => {
    // initial transform-related styling hints
    containerRef.style.willChange = 'transform';
    containerRef.style.backfaceVisibility = 'hidden';

    entryInteract = new OnCanvasFrameInteract(
      svgRef,
      () => {
        return {
          x: entry.transform.x,
          y: entry.transform.y,
          width: viewWidth(),
          height: viewHeight(),
          rotation: entry.transform.rotation,
        };
      },
      {
        keepAspect: projectStore.imagePool.state.preserveAspectRatio ? 'always' : 'shift',
        snapToPixel: false,
        allowInvert: true,
        sessionLabel: 'image transform',
        onStart: (_startRect: FrameRect) => {
          entryOnDragStart = cloneEntry(entry);
          baselineOnDragStart = projectSession.getState();
        },
        onChange: (r: FrameRect) => {
          // resize entry based on change
          const newScaleX = Math.abs(r.width / entry.base.width);
          const newScaleY = Math.abs(r.height / entry.base.height);
          let flipX = entryOnDragStart?.transform.flipX ?? false;
          let flipY = entryOnDragStart?.transform.flipY ?? false;
          if (r.width < 0) {
            r.width = Math.abs(r.width);
            r.x -= r.width;
            flipX = !entryOnDragStart?.transform.flipX;
          }
          if (r.height < 0) {
            r.height = Math.abs(r.height);
            r.y -= r.height;
            flipY = !entryOnDragStart?.transform.flipY;
          }
          const newTransform = {
            ...r,
            scaleX: newScaleX,
            scaleY: newScaleY,
            flipX,
            flipY,
          };
          updateEntryPartial(
            entry.id,
            {
              transform: newTransform,
            },
            { register: false }
          );
        },
        onCommit: (_startRect, _endRect, _e) => {
          if (entryOnDragStart) {
            registerEntryUpdate(entry.id, entryOnDragStart, entry, {
              baselineState: baselineOnDragStart,
              context: { icon: '/assets/icons/actions/image.png', description: `update image / ${entry.descriptionName ?? entry.id}` },
            });
          }
          entryOnDragStart = undefined;
          baselineOnDragStart = undefined;
        },
        onCancel: (_start, _e) => {
          if (baselineOnDragStart) {
            projectSession.commit(baselineOnDragStart, { label: 'cancel image transform', register: false });
          }
          entryOnDragStart = undefined;
          baselineOnDragStart = undefined;
        },
      }
    );
    entryInteract.setInteractListeners();

    const canvasArea = document.getElementById('canvas-area');

    const handleImageSelection = (e: MouseEvent) => {
      if (!canvasArea?.contains(e.target as HTMLElement)) return;
      if (containerRef && !containerRef.contains(e.target as HTMLElement)) {
        if (projectStore.imagePool.state.selectedEntryId === entry.id) {
          selectEntry(undefined);
        }
      } else {
        selectEntry(entry.id);
      }
    };

    document.addEventListener('click', handleImageSelection);

    onCleanup(() => {
      document.removeEventListener('click', handleImageSelection);
      entryInteract?.removeInteractListeners();
    });
  });

  createEffect(() => {
    const preserveAspectRatio = projectStore.imagePool.state.preserveAspectRatio;
    entryInteract?.setOptions({ keepAspect: preserveAspectRatio ? 'always' : 'shift' });
  });

  const handleContextMenu = (e: PointerEvent | MouseEvent) => {
    e.preventDefault();
    // every item on this menu edits the project; none are offered while an operation holds the window.
    if (isBusy()) return;
    e.stopPropagation();
    e.stopImmediatePropagation();
    selectEntry(entry.id);
    showContextMenu(
      buildImagePoolEntryContextMenu(entry, {
        onHide: () => selectEntry(undefined),
        onShow: () => selectEntry(entry.id),
      }),
      e
    );
  };

  return (
    <div
      class={imageRoot}
      id={entry.id}
      ref={(el) => (containerRef = el)}
      style={{
        display: entry.visible || projectStore.imagePool.state.selectedEntryId === entry.id ? 'flex' : 'none',
        width: `${viewWidth()}px`,
        height: `${viewHeight()}px`,
        transform: `translate(${entry.transform.x}px, ${entry.transform.y}px)`,
        cursor: projectStore.imagePool.state.selectedEntryId === entry.id ? 'all-scroll' : undefined,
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
          transform: `rotate(${entry.transform.rotation}deg)`,
        }}
      >
        <img
          src={imageSrc()}
          width={entry.base.width}
          height={entry.base.height}
          class={overlay}
          style={{
            'pointer-events': 'none',
            'touch-action': 'none',
            'image-rendering': 'pixelated',
            'transform-origin': 'center center',
            scale: `${entry.transform.flipX ? -1 : 1} ${entry.transform.flipY ? -1 : 1}`,
            opacity: entry.visible ? 1 : projectStore.imagePool.state.selectedEntryId === entry.id ? 0.5 : 0,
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
          transform: `rotate(${entry.transform.rotation}deg)`,
        }}
      >
        {/* 内部ドラッグ用の透明サーフェス */}
        <rect class={clsx('drag-surface', overlay)} fill={'transparent'} pointer-events={'all'} style={{ cursor: 'move' }} />
        {/* border rect */}
        <rect
          class={clsx('border-rect', overlay)}
          fill='none'
          stroke-opacity={projectStore.imagePool.state.selectedEntryId === entry.id ? 1 : 0.15}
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
          visible={projectStore.imagePool.state.selectedEntryId === entry.id}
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
          transform: `rotate(${entry.transform.rotation}deg)`,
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
            opacity: projectStore.imagePool.state.selectedEntryId === entry.id ? 1 : 0.5,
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

export default Image;

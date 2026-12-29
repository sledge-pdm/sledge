import { Component, createEffect, createSignal, on, onCleanup, onMount, Show } from 'solid-js';
import { StrokeCanvas } from './canvas/StrokeCanvas';
import WebGLCanvas from './canvas/WebGLCanvas';
import CanvasAreaInteract from './CanvasAreaInteract';
import CanvasControls from './hud/CanvasControls';

import { css } from '@acab/ecsstatic';
import { centeringCanvas, fitCanvasInVisibleArea } from '~/features/canvas';
import { coordinateTransform } from '~/features/canvas/transform/UnifiedCoordinateTransform';
import { appearanceStore, interactStore } from '~/stores/EditorStores';
import { window as platformWindow, UnlistenFn } from '~/utils/platform';

import CanvasError from '~/components/canvas/hud/CanvasError';
import Cursor from '~/components/canvas/hud/Cursor';
import Ruler from '~/components/canvas/hud/measures/ruler/Ruler';
import { FloatingAreaMenu, SelectionAreaMenu } from '~/components/canvas/overlays/area_menu/CanvasAreaMenus';
import CanvasOverlaySVG from '~/components/canvas/overlays/CanvasOverlaySVG';
import { CanvasImages } from '~/components/canvas/overlays/images/CanvasImages';
import CanvasResizeFrame from '~/components/canvas/overlays/resize_frame/CanvasResizeFrame';
import RuntimeErrorToast from '~/components/global/error/RuntimeErrorToast';
import SideSectionsOverlay from '~/components/section/SideSectionOverlay';
import { globalConfig } from '~/stores/GlobalStores';

const canvasArea = css`
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
`;

const sectionsContainer = css`
  display: flex;
  position: absolute;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
`;

const sectionsBetweenAreaContainer = css`
  display: flex;
  flex-direction: column;
  position: relative;
  flex-grow: 1;
  width: 0;
  pointer-events: none;
`;

const sectionsBetweenArea = css`
  display: flex;
  flex-direction: row;
  inset: 0;
  box-sizing: content-box;
  flex-grow: 1;
  position: relative;
  pointer-events: none;
`;

const canvasAreaWrapper = css`
  display: flex;
  position: absolute;
  width: 100%;
  height: 100%;
  overflow: hidden;
  touch-action: none;
`;

const canvasOverlayRoot = css`
  position: absolute;
  inset: 0;
  overflow: visible;
  pointer-events: none;
`;

const centerMarker = css`
  position: absolute;
  top: 50%;
  left: 50%;
  width: 0px;
  height: 0px;
  background-color: red;
`;

const CanvasArea: Component = () => {
  let wrapper: HTMLDivElement;
  const [outerMenuHost, setOuterMenuHost] = createSignal<HTMLDivElement | undefined>();

  let interact: CanvasAreaInteract | undefined = undefined;
  let unlistenOnResized: Promise<UnlistenFn> | undefined;

  createEffect(
    on(
      () => [appearanceStore.leftSide.width, appearanceStore.rightSide.width],
      () => {
        coordinateTransform.clearCache();
        centeringCanvas();
      },
      { defer: true }
    )
  );

  onMount(() => {
    unlistenOnResized = platformWindow.getCurrentWindow().onResized(async () => {
      // 座標変換キャッシュをクリア
      coordinateTransform.clearCache();

      const isMaximize = await platformWindow.getCurrentWindow().isMaximized();
      const flag = isMaximize ? globalConfig.editor.centerCanvasOnMaximize : globalConfig.editor.centerCanvasOnResize;
      if (flag === 'offset') {
        centeringCanvas();
      }
      if (flag === 'offset_zoom') {
        fitCanvasInVisibleArea();
      }
    });

    fitCanvasInVisibleArea();

    interact = new CanvasAreaInteract(wrapper);
    interact.setInteractListeners();
  });
  onCleanup(() => {
    unlistenOnResized?.then((callback) => callback());
    interact?.removeInteractListeners();
  });

  return (
    <div class={canvasArea}>
      <div
        id='canvas-area'
        ref={(el) => {
          wrapper = el;
        }}
        class={canvasAreaWrapper}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopImmediatePropagation();
        }}
      >
        <WebGLCanvas />
        <StrokeCanvas />

        <div id='canvas-overlay-root' class={canvasOverlayRoot}>
          <CanvasOverlaySVG />
          <CanvasImages />
          <SelectionAreaMenu outerHost={outerMenuHost} />
          <FloatingAreaMenu outerHost={outerMenuHost} />
          <Show when={interactStore.isCanvasSizeFrameMode}>
            <CanvasResizeFrame />
          </Show>
        </div>
        <Cursor />
      </div>
      <div class={sectionsContainer}>
        <SideSectionsOverlay side='leftSide' />
        {/* content between side sections */}
        <div class={sectionsBetweenAreaContainer}>
          <div id='sections-between-area' class={sectionsBetweenArea}>
            <Show when={appearanceStore.ruler}>
              <Ruler />
            </Show>
            <div id='between-area-center' class={centerMarker} />

            <CanvasControls />
            <div ref={setOuterMenuHost} style={{ position: 'absolute', inset: '0', 'pointer-events': 'none' }} />
            <CanvasError />

            <RuntimeErrorToast />
          </div>
        </div>
        <SideSectionsOverlay side='rightSide' />
      </div>
    </div>
  );
};

export default CanvasArea;

import { css } from '@acab/ecsstatic';
import { Vec2 } from '@sledge-pdm/engine';
import { color, Icon } from '@sledge-pdm/ui';
import { Component, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { setAppearanceStore } from '~/stores/EditorStores';
import { FloatingControllerInteract } from './FloatingControllerInteract';

const root = css`
  position: fixed;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--color-border);
  border-radius: 2px;
  z-index: var(--zindex-floating-controller);
  touch-action: none;
  user-select: none;
`;
const rootBackground = css`
  position: absolute;
  width: 100%;
  height: 100%;
  top: 0;
  left: 0;
  touch-action: none;
  user-select: none;
  background-color: var(--color-background);
  opacity: 0.7;
`;
const titlebar = css`
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  padding: 4px;
  border-bottom: 1px solid var(--color-border);
  touch-action: none;
  user-select: none;
`;
const titlebarBackground = css`
  position: absolute;
  width: 100%;
  height: 100%;
  top: 0;
  left: 0;
  touch-action: none;
  user-select: none;
`;
const titlebarSpacer = css`
  flex-grow: 1;
`;
const controlZoomText = css`
  color: var(--color-muted);
  pointer-events: all;
  cursor: pointer;
  z-index: var(--zindex-floating-controller);
  margin-left: 2px;
`;

const controlContainer = css`
  display: flex;
  flex-direction: row;
  gap: 12px;
  padding: 8px;
`;
const iconContainer = css`
  cursor: pointer;
  z-index: calc(var(--zindex-floating-controller) + 2);
  padding: 2px;
`;
const panContainer = css`
  position: relative;
  display: flex;
  flex-direction: column;
  width: 48px;
  height: 48px;
`;
const panFrame = css`
  position: absolute;
  width: 48px;
  height: 48px;
  image-rendering: pixelated;
`;
const panStick = css`
  position: absolute;
  width: 16px;
  height: 16px;
  image-rendering: pixelated;
  cursor: pointer;
  transform: translate(-50%, -50%);
  transition: opacity 0.2s ease;
`;
const zoomContainer = css`
  position: relative;
  display: flex;
  flex-direction: column;
  width: 20px;
  height: 48px;
  align-items: center;
`;
const zoomBackground = css`
  height: 48px;
  image-rendering: pixelated;
  touch-action: none;
`;
const zoomHandle = css`
  position: absolute;
  width: 16px;
  image-rendering: pixelated;
  transform: translateY(-50%);
  cursor: pointer;
  transition: opacity 0.2s ease;
`;

const FloatingController: Component = () => {
  const [position, setPosition] = createSignal<Vec2>({ x: 0, y: 0 });
  const [positionLocked, setPositionLocked] = createSignal(false);

  const [panStickPosition, setPanStickPosition] = createSignal<Vec2>({ x: 0.5, y: 0.5 });
  const [zoomFaderPosition, setZoomFaderPosition] = createSignal(0.5);

  const zoomToggles: number[] = [1, 1.5, 2];
  const [controlZoom, setControlZoom] = createSignal<number>(zoomToggles[0]);

  let panZoomController: FloatingControllerInteract;

  onMount(() => {
    const sectionsBetweenArea = document.getElementById('sections-between-area');
    const areaRect = sectionsBetweenArea?.getBoundingClientRect();
    if (areaRect) {
      const margin = 16;
      setPosition({ x: areaRect.x + margin, y: areaRect.y + margin });
    }

    panZoomController = new FloatingControllerInteract();
  });

  onCleanup(() => {
    panZoomController?.dispose();
    if (windowDragState.pointerId !== null) {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', finalizeWindowDrag);
      window.removeEventListener('pointercancel', finalizeWindowDrag);
      windowDragState.pointerId = null;
    }
  });

  const windowDragState = {
    pointerId: null as number | null,
    lastX: 0,
    lastY: 0,
  };

  const handleWindowPointerMove = (e: PointerEvent) => {
    if (windowDragState.pointerId !== e.pointerId) return;
    const dx = e.clientX - windowDragState.lastX;
    const dy = e.clientY - windowDragState.lastY;
    windowDragState.lastX = e.clientX;
    windowDragState.lastY = e.clientY;
    setPosition((p) => ({ x: p.x + dx, y: p.y + dy }));
  };

  const finalizeWindowDrag = (e: PointerEvent) => {
    if (windowDragState.pointerId !== e.pointerId) return;
    window.removeEventListener('pointermove', handleWindowPointerMove);
    window.removeEventListener('pointerup', finalizeWindowDrag);
    window.removeEventListener('pointercancel', finalizeWindowDrag);
    windowDragState.pointerId = null;
  };

  const handleWindowPointerDown = (e: PointerEvent) => {
    if (positionLocked()) return;
    if (windowDragState.pointerId !== null) return;

    windowDragState.pointerId = e.pointerId;
    windowDragState.lastX = e.clientX;
    windowDragState.lastY = e.clientY;

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', finalizeWindowDrag);
    window.addEventListener('pointercancel', finalizeWindowDrag);
  };

  const handlePanPointerDown = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const panEl = e.currentTarget as HTMLElement;
    panEl.setPointerCapture(e.pointerId);

    const handlePanMove = (moveEvent: PointerEvent) => {
      const rect = panEl.parentElement!.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      const relativeX = (moveEvent.clientX - centerX) / (rect.width / 2);
      const relativeY = (moveEvent.clientY - centerY) / (rect.height / 2);

      const distance = Math.sqrt(relativeX * relativeX + relativeY * relativeY);
      const normalizedX = distance > 1 ? relativeX / distance : relativeX;
      const normalizedY = distance > 1 ? relativeY / distance : relativeY;

      const stickX = (normalizedX + 1) * 0.5;
      const stickY = (normalizedY + 1) * 0.5;

      setPanStickPosition({ x: stickX, y: stickY });
      panZoomController.setPanFromNormalized(stickX, stickY);
    };

    const handlePanUp = () => {
      panEl.releasePointerCapture(e.pointerId);
      setPanStickPosition({ x: 0.5, y: 0.5 });
      panZoomController.releasePan();

      panEl.removeEventListener('pointermove', handlePanMove);
      panEl.removeEventListener('pointerup', handlePanUp);
    };

    panEl.addEventListener('pointermove', handlePanMove);
    panEl.addEventListener('pointerup', handlePanUp);
  };

  const handleZoomPointerDown = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const zoomEl = e.currentTarget as HTMLElement;
    zoomEl.setPointerCapture(e.pointerId);

    const handleZoomMove = (moveEvent: PointerEvent) => {
      const rect = zoomEl.parentElement!.getBoundingClientRect();
      const relativeY = (moveEvent.clientY - rect.top) / rect.height;
      const clampedY = Math.max(0, Math.min(1, relativeY));

      setZoomFaderPosition(clampedY);
      panZoomController.setZoomFromNormalized(1 - clampedY);
    };

    const handleZoomUp = () => {
      zoomEl.releasePointerCapture(e.pointerId);
      setZoomFaderPosition(0.5);
      panZoomController.releaseZoom();

      zoomEl.removeEventListener('pointermove', handleZoomMove);
      zoomEl.removeEventListener('pointerup', handleZoomUp);
    };

    zoomEl.addEventListener('pointermove', handleZoomMove);
    zoomEl.addEventListener('pointerup', handleZoomUp);
  };

  return (
    <div
      class={root}
      style={{
        left: `${position().x}px`,
        top: `${position().y}px`,
      }}
    >
      <div class={rootBackground} />
      <div class={titlebar}>
        <Show when={!positionLocked()}>
          <a
            class={controlZoomText}
            onClick={() => {
              const idx = zoomToggles.indexOf(controlZoom());
              if (idx >= 0) {
                const next = idx >= zoomToggles.length - 1 ? 0 : idx + 1;
                setControlZoom(zoomToggles[next]);
              } else {
                setControlZoom(zoomToggles[0]);
              }
            }}
          >
            x{controlZoom()}
          </a>
        </Show>
        <div class={titlebarSpacer} />

        <div
          class={iconContainer}
          onClick={() => {
            setPositionLocked(!positionLocked());
          }}
          title={positionLocked() ? 'Unlock position' : 'Lock position'}
        >
          <Icon
            src={positionLocked() ? '/assets/icons/misc/lock_closed.png' : '/assets/icons/misc/lock_opened.png'}
            base={8}
            color={'var(--color-on-background)'}
          />
        </div>
        <div
          class={iconContainer}
          onClick={() => {
            setAppearanceStore('floatingController', false);
          }}
          title='Hide controller'
        >
          <Icon src={'/assets/icons/misc/remove.png'} base={8} color={'var(--color-on-background)'} />
        </div>

        <div
          title={positionLocked() ? 'Locked (click to unlock)' : 'Draggable (click to lock)'}
          class={titlebarBackground}
          onPointerDown={handleWindowPointerDown}
        />
      </div>
      <div
        class={controlContainer}
        style={{
          zoom: controlZoom(),
        }}
      >
        <div class={panContainer} title='Pan Control - Drag to pan canvas'>
          <div class={panFrame} onPointerDown={handlePanPointerDown}>
            <Icon src={'/assets/icons/onscreen_control/stick_frame_24.png'} base={24} scale={2} color={color.onBackground} />
          </div>
          <div
            class={panStick}
            style={{
              left: `${panStickPosition().x * 100}%`,
              top: `${panStickPosition().y * 100}%`,
            }}
            onPointerDown={handlePanPointerDown}
          >
            <Icon src={'/assets/icons/onscreen_control/stick_handle_8.png'} base={8} scale={2} color={color.onBackground} />
          </div>
        </div>
        <div class={zoomContainer} title='Zoom Control - Up: Zoom in, Down: Zoom out'>
          <div class={zoomBackground} onPointerDown={handleZoomPointerDown}>
            <Icon src={'/assets/icons/onscreen_control/bar_frame_48.png'} base={48} scale={1} color={color.onBackground} />
          </div>
          <div
            class={zoomHandle}
            style={{
              top: `${zoomFaderPosition() * 100}%`,
            }}
            onPointerDown={handleZoomPointerDown}
          >
            <Icon src={'/assets/icons/onscreen_control/bar_handle_8.png'} base={8} scale={2} color={color.onBackground} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default FloatingController;

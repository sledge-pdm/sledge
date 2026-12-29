import { Component, For, onCleanup, onMount } from 'solid-js';
import { imageIds, project } from '~/engine';
import CanvasImage from './CanvasImage';

export const CanvasImages: Component = () => {
  let rootRef: HTMLDivElement | undefined;

  onMount(() => {
    const canvasArea = document.getElementById('canvas-area');
    const handleDocumentClick = (e: MouseEvent) => {
      if (!canvasArea?.contains(e.target as Node)) return;
      if (!project.images.selectedId) return;
      if (rootRef && rootRef.contains(e.target as Node)) return;
      project.images.setSelected(undefined);
    };
    document.addEventListener('click', handleDocumentClick);
    onCleanup(() => {
      document.removeEventListener('click', handleDocumentClick);
    });
  });

  return (
    <div
      ref={rootRef}
      style={{
        position: 'absolute',
        inset: 0,
        'z-index': 'var(--zindex-canvas-images)',
        'pointer-events': 'none',
        'touch-action': 'none',
      }}
    >
      <For each={imageIds()}>{(id, i) => <CanvasImage imageId={id} index={i()} />}</For>
    </div>
  );
};

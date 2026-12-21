import { Component, For } from 'solid-js';
import { projectStore } from '~/stores/RuntimeProjectStore';
import CanvasImage from './CanvasImage';

export const CanvasImages: Component = () => {
  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: `${projectStore.canvas.size.width}px`,
        height: `${projectStore.canvas.size.height}px`,
        'z-index': 'var(--zindex-canvas-images)',
        'pointer-events': 'none',
        'touch-action': 'none',
      }}
    >
      <For each={projectStore.images.items}>{(item, i) => item && <CanvasImage item={item} index={i()} />}</For>
    </div>
  );
};

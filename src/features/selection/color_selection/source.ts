import { project } from '~/engine';
import { activeLayer } from '~/features/layer';
import { projectStore } from '~/stores/RuntimeProjectStore';
import type { ColorSelectionSource, ColorSelectionTarget } from './types';

export function buildColorSelectionSource(target: ColorSelectionTarget): ColorSelectionSource | undefined {
  const width = projectStore.canvas.size.width;
  const height = projectStore.canvas.size.height;
  if (width <= 0 || height <= 0) return;

  if (target === 'layer') {
    const layer = activeLayer();
    if (!layer) return;
    return {
      target,
      width,
      height,
      buffer: new Uint8ClampedArray(project.layers.readRgba(layer.id)),
    };
  }

  const buffer = project.canvas.readCompositedRgba({ includeBackground: false });
  if (buffer.length !== width * height * 4) return;

  return {
    target,
    width,
    height,
    buffer,
  };
}

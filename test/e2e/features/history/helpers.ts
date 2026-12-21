import { createEmptySurface, type Layer } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { NEW_LAYER_PROPS } from '~/features/layer/service';
import { createWebGLCanvas } from '../../../support/e2e';

export const buildLayer = (id: string, name = id): Layer => ({
  ...NEW_LAYER_PROPS,
  id,
  name,
  surface: createEmptySurface('rgba8'),
});

export const resetStore = (layers: Layer[], canvasSize: { width: number; height: number } = { width: 1, height: 1 }) => {
  project.io.resetWithLayers(layers, canvasSize);
};

export const setupWebGL = (): HTMLCanvasElement => {
  const { canvas } = createWebGLCanvas();
  return canvas;
};

export const registerLayers = (layers: Layer[], width: number, height: number, buffer?: Uint8ClampedArray) => {
  const baseBuffer = buffer ?? new Uint8ClampedArray(width * height * 4);
  const currentSize = project.canvas.size;
  if (currentSize.width !== width || currentSize.height !== height) {
    project.canvas.resize({ width, height }, { srcOrigin: { x: 0, y: 0 }, destOrigin: { x: 0, y: 0 }, register: false });
  }
  for (const layer of layers) {
    if (project.layers.get(layer.id)) {
      project.layers.replaceRgba(layer.id, new Uint8ClampedArray(baseBuffer), { register: false });
    } else {
      project.layers.add(
        project.layers.list.length,
        {
          id: layer.id,
          name: layer.name,
          visible: layer.visible,
          opacity: layer.opacity,
          blendMode: layer.blendMode,
        },
        { initRgba: new Uint8ClampedArray(baseBuffer), register: false, activate: false }
      );
    }
  }
};

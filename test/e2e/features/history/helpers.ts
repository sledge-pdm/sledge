import { Layer } from '@sledge-pdm/core';
import { projectSession } from '~/engine';
import { NEW_LAYER_PROPS } from '~/features/layer/service';
import { createWebGLCanvas } from '../../../support/e2e';

export const buildLayer = (id: string, name = id): Layer => ({
  ...NEW_LAYER_PROPS,
  id,
  name,
});

export const resetStore = (layers: Layer[], canvasSize: { width: number; height: number } = { width: 1, height: 1 }) => {
  projectSession.resetWithLayers(layers, canvasSize);
};

export const setupWebGL = (): HTMLCanvasElement => {
  const { canvas } = createWebGLCanvas();
  return canvas;
};

export const registerLayers = (layers: Layer[], width: number, height: number, buffer?: Uint8ClampedArray) => {
  const baseBuffer = buffer ?? new Uint8ClampedArray(width * height * 4);
  const currentSize = projectSession.getState().canvasSize;
  if (currentSize.width !== width || currentSize.height !== height) {
    projectSession.resizeCanvas({ width, height }, { x: 0, y: 0 }, { x: 0, y: 0 }, { register: false });
  }
  for (const layer of layers) {
    if (projectSession.getLayer(layer.id)) {
      projectSession.replaceLayerPixels(layer.id, new Uint8ClampedArray(baseBuffer), { register: false });
    } else {
      projectSession.addLayer(
        projectSession.getState().layers.length,
        {
          id: layer.id,
          name: layer.name,
          type: layer.type,
          visible: layer.enabled,
          opacity: layer.opacity,
          blendMode: layer.mode,
          cutFreeze: layer.cutFreeze,
        },
        { initImage: new Uint8ClampedArray(baseBuffer), register: false, activate: false }
      );
    }
  }
};

import type { EffectSpec } from '@sledge-pdm/engine';
import { applyEffectWebGL } from '@sledge-pdm/engine/webgl';
import { getActivePreviewPatches, project, setActivePreviewPatches } from '~/engine';
import { refuseIfGestureOpen } from '~/features/canvas/interactionGuard';
import { getWebGLContext } from '~/webgl/CanvasRenderer';
import { requestCanvasRender } from '~/webgl/service';

project.subscribe((ev) => {
  if (ev.kind !== 'ui' && getActivePreviewPatches().length > 0) {
    setActivePreviewPatches([]);
  }
});

export function applyEffect(layerId: string | undefined, fxName: string, spec: EffectSpec): boolean {
  if (!layerId) return false;
  if (refuseIfGestureOpen(`applying ${fxName}`, 'Effects')) return false;

  const layer = project.layers.get(layerId);
  if (!layer) return false;

  const patch = applyEffectWebGL(getWebGLContext(), {
    layerId,
    surface: layer.surface,
    canvasSize: project.canvas.size,
    tiles: project.tiles,
    spec,
  });

  if (getActivePreviewPatches().length > 0) {
    setActivePreviewPatches([]);
  }

  project.layers.applyPatch(patch, {
    label: `fx / ${fxName}`,
    actionKind: 'effect',
  });
  requestCanvasRender(`Apply FX (${fxName}) for ${layerId}`);
  return true;
}

export function previewEffect(layerId: string | undefined, spec: EffectSpec): boolean {
  if (!layerId) return false;
  const layer = project.layers.get(layerId);
  if (!layer) return false;

  const patch = applyEffectWebGL(getWebGLContext(), {
    layerId,
    surface: layer.surface,
    canvasSize: project.canvas.size,
    tiles: project.tiles,
    spec,
  });

  setActivePreviewPatches([patch]);
  requestCanvasRender(`Preview FX for ${layerId}`);
  return true;
}

export function clearEffectPreview(): void {
  if (getActivePreviewPatches().length > 0) {
    setActivePreviewPatches([]);
    requestCanvasRender('Clear FX preview');
  }
}

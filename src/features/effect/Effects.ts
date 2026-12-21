import type { EffectSpec } from '@sledge-pdm/engine';
import { applyEffectWebGL } from '@sledge-pdm/engine/webgl';
import { getActivePreviewPatches, hasActiveStroke, project, setActivePreviewPatches } from '~/engine';
import { logUserError } from '~/features/log/service';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { getWebGLContext } from '~/webgl/CanvasRenderer';
import { requestCanvasRender } from '~/webgl/service';

export function applyEffect(layerId: string | undefined, fxName: string, spec: EffectSpec): boolean {
  if (!layerId) return false;
  const open: string[] = [];
  if (hasActiveStroke()) open.push('stroke');
  if (floatingMoveManager.isMoving()) open.push('move');
  if (open.length > 0) {
    logUserError(`commit or cancel ${open.join(', ')} before applying ${fxName}.`, { label: 'Effects' });
    return false;
  }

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

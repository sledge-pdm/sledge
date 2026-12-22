import type { EffectSpec, Layer, LayerPatch } from '@sledge-pdm/engine';
import { applyEffectWebGL } from '@sledge-pdm/engine/webgl';
import { getActivePreviewPatches, project, setActivePreviewPatches } from '~/engine';
import { isBusy } from '~/features/busy';
import { refuseIfGestureOpen } from '~/features/canvas/interactionGuard';
import { perfCollector } from '~/features/perf';
import { getWebGLContext } from '~/webgl/CanvasRenderer';

project.subscribe((ev) => {
  if (ev.kind !== 'ui' && getActivePreviewPatches().length > 0) {
    setActivePreviewPatches([]);
  }
});

export function computeEffectPatches(gl: WebGL2RenderingContext | null, layers: readonly Layer[], spec: EffectSpec): LayerPatch[] {
  if (!gl) return [];
  const canvasSize = project.canvas.size;
  const patches: LayerPatch[] = [];
  for (const layer of layers) {
    if (layer.surface.tiles.size === 0) continue;
    patches.push(
      applyEffectWebGL(gl, {
        layerId: layer.id,
        surface: layer.surface,
        canvasSize,
        tiles: project.tiles,
        spec,
      })
    );
  }
  return patches;
}

export function applyEffect(layerId: string | undefined, fxName: string, spec: EffectSpec): boolean {
  if (!layerId || isBusy()) return false;
  if (refuseIfGestureOpen(`applying ${fxName}`, 'Effects')) return false;

  const layer = project.layers.get(layerId);
  if (!layer) return false;

  const gl = getWebGLContext();
  return perfCollector.measureOpSync(
    {
      kind: 'effect.apply',
      category: 'effect',
      mode: 'oneshot',
      params: {
        effectName: fxName,
        specKind: spec.kind,
        backend: gl ? 'webgl' : 'cpu',
      },
    },
    (op) => {
      const tCompute0 = op ? performance.now() : 0;
      const patch = applyEffectWebGL(gl, {
        layerId,
        surface: layer.surface,
        canvasSize: project.canvas.size,
        tiles: project.tiles,
        spec,
      });
      if (op) {
        op.addPhase('compute', performance.now() - tCompute0);
        op.setParam('touchedTiles', patch.tiles.size);
      }

      if (getActivePreviewPatches().length > 0) {
        setActivePreviewPatches([]);
      }

      const tApply0 = op ? performance.now() : 0;
      project.layers.applyPatch(patch, {
        label: `fx / ${fxName}`,
        actionKind: 'effect',
      });
      if (op) op.addPhase('applyPatch', performance.now() - tApply0);
      return true;
    }
  );
}

export function previewEffect(layerId: string | undefined, spec: EffectSpec): boolean {
  if (!layerId || isBusy()) return false;
  if (refuseIfGestureOpen('previewing an effect', 'Effects')) return false;
  const layer = project.layers.get(layerId);
  if (!layer) return false;

  const gl = getWebGLContext();
  return perfCollector.measureOpSync(
    {
      kind: 'effect.preview',
      category: 'effect',
      mode: 'oneshot',
      params: {
        effectName: spec.kind,
        backend: gl ? 'webgl' : 'cpu',
      },
    },
    (op) => {
      const tCompute0 = op ? performance.now() : 0;
      const patch = applyEffectWebGL(gl, {
        layerId,
        surface: layer.surface,
        canvasSize: project.canvas.size,
        tiles: project.tiles,
        spec,
      });
      if (op) {
        op.addPhase('compute', performance.now() - tCompute0);
        op.setParam('touchedTiles', patch.tiles.size);
      }

      setActivePreviewPatches([patch]);
      return true;
    }
  );
}

export function clearEffectPreview(): void {
  if (getActivePreviewPatches().length > 0) {
    setActivePreviewPatches([]);
  }
}

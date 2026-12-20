import type { EffectSpec } from '@sledge-pdm/frasco';
import { projectSession } from '~/engine';
import { refuseIfExclusiveEditSession } from '~/features/edit_session';
import { updateFrascoCanvas } from '~/webgl/service';

export function applyEffect(layerId: string | undefined, fxName: string, spec: EffectSpec): boolean {
  if (!layerId) return false;
  if (refuseIfExclusiveEditSession(`applying ${fxName}`)) return false;

  const applied = projectSession.applyEffect(layerId, fxName, spec);
  if (applied) {
    updateFrascoCanvas(`Apply FX (${fxName}) for ${layerId}`);
  }
  return applied;
}

export function previewEffect(layerId: string | undefined, spec: EffectSpec): boolean {
  if (!layerId) return false;
  const ok = projectSession.setEffectPreview(layerId, spec);
  if (ok) {
    updateFrascoCanvas(`Preview FX for ${layerId}`);
  }
  return ok;
}

export function clearEffectPreview(): void {
  if (projectSession.getStage().kind === 'effectPreview') {
    projectSession.cancelStage();
    updateFrascoCanvas('Clear FX preview');
  }
}

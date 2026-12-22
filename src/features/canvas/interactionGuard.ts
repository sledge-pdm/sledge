import { finalizeActiveFrameInteractions } from '~/components/canvas/overlays/OnCanvasFrameInteract';
import { finalizeActiveStroke, hasActiveStroke } from '~/engine';
import { logUserError } from '~/features/log/service';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';

export function refuseIfGestureOpen(action: string, label: string): boolean {
  const open: string[] = [];
  if (hasActiveStroke()) open.push('stroke');
  if (floatingMoveManager.isMoving()) open.push('move');
  if (open.length === 0) return false;
  logUserError(`commit or cancel ${open.join(', ')} before ${action}.`, { label });
  return true;
}

export function settleInFlightInteractions(): void {
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (active instanceof HTMLElement && isEditableElement(active)) {
    active.blur();
  }
  finalizeActiveStroke();
  if (floatingMoveManager.isMoving()) {
    floatingMoveManager.commit();
  }
  finalizeActiveFrameInteractions();
}

function isEditableElement(element: HTMLElement): boolean {
  const tagName = element.tagName.toLowerCase();
  return tagName === 'input' || tagName === 'textarea' || tagName === 'select' || element.isContentEditable;
}

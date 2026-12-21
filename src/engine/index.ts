import { FloatingMove, ProjectSession, Stroke, type LayerPatch, type RenderOverlay } from '@sledge-pdm/engine';

export const project = new ProjectSession();

let activeStroke: Stroke | null = null;
let activeStrokeFinalizer: (() => void) | null = null;
let activeFloatingMove: FloatingMove | null = null;
let activePreviewPatches: readonly LayerPatch[] = [];

export function getActiveStroke(): Stroke | null {
  return activeStroke;
}

export function setActiveStroke(stroke: Stroke | null): void {
  activeStroke = stroke;
}

export function setActiveStrokeFinalizer(finalizer: (() => void) | null): void {
  activeStrokeFinalizer = finalizer;
}

export function hasActiveStroke(): boolean {
  return activeStroke !== null || activeStrokeFinalizer !== null;
}

export function finalizeActiveStroke(): boolean {
  if (activeStrokeFinalizer) {
    const fn = activeStrokeFinalizer;
    activeStrokeFinalizer = null;
    fn();
    return true;
  }
  if (activeStroke) {
    activeStroke = null;
    return true;
  }
  return false;
}

export function getActiveFloatingMove(): FloatingMove | null {
  return activeFloatingMove;
}

export function setActiveFloatingMove(move: FloatingMove | null): void {
  activeFloatingMove = move;
}

export function getActivePreviewPatches(): readonly LayerPatch[] {
  return activePreviewPatches;
}

export function setActivePreviewPatches(patches: readonly LayerPatch[]): void {
  activePreviewPatches = patches;
}

export function clearAllRenderOverlays(): void {
  activeStroke = null;
  activeStrokeFinalizer = null;
  activeFloatingMove = null;
  activePreviewPatches = [];
}

export function collectRenderOverlays(): RenderOverlay[] {
  const overlays: RenderOverlay[] = [];
  for (const patch of activePreviewPatches) {
    overlays.push(patch);
  }
  if (activeStroke) {
    overlays.push(activeStroke);
  }
  if (activeFloatingMove) {
    overlays.push(activeFloatingMove);
  }
  return overlays;
}

import {
  FloatingMove,
  ProjectSession,
  rgbaEqual,
  Stroke,
  type LayerPatch,
  type ProjectChangeEvent,
  type RenderOverlay,
  type RGBA,
  type Size2D,
} from '@sledge-pdm/engine';
import { Accessor, batch, createSignal, Setter } from 'solid-js';
import { normalizeMaxLayerCount } from '~/config/GlobalConfig';
import { perfCollector } from '~/features/perf';
import { globalConfig } from '~/stores/GlobalStores';

export const project = new ProjectSession();

project.history.setMaxHistoryGetter(() => globalConfig.editor.maxHistoryItemsCount);
project.layers.setMaxLayerCountGetter(() => normalizeMaxLayerCount(Number(globalConfig.editor.maxLayerCount)));

const sizeEqual = (a: Size2D, b: Size2D): boolean => a.width === b.width && a.height === b.height;

const stringArrayEqual = (a: readonly string[], b: readonly string[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
};

const stringSetEqual = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => {
  if (a.size !== b.size) return false;
  for (const id of a) {
    if (!b.has(id)) return false;
  }
  return true;
};

const [canvasSize, setCanvasSize] = createSignal<Size2D>(project.canvas.size, { equals: sizeEqual });
const [canvasBackground, setCanvasBackground] = createSignal<RGBA>(project.canvas.background, { equals: rgbaEqual });

const [layerIds, setLayerIds] = createSignal<readonly string[]>(
  project.layers.list.map((l) => l.id),
  { equals: stringArrayEqual }
);
const [layersRev, setLayersRev] = createSignal(0);
const [activeLayerId, setActiveLayerId] = createSignal(project.layers.activeId);
const [layerSelectionEnabled, setLayerSelectionEnabled] = createSignal(project.layers.selectionEnabled);
const [selectedLayerIds, setSelectedLayerIds] = createSignal<ReadonlySet<string>>(new Set(project.layers.selectedIds), {
  equals: stringSetEqual,
});

const [imageIds, setImageIds] = createSignal<readonly string[]>(
  project.images.items.map((img) => img.id),
  { equals: stringArrayEqual }
);
const [imagesRev, setImagesRev] = createSignal(0);
const [selectedImageId, setSelectedImageId] = createSignal<string | undefined>(project.images.selectedId);

const [snapshotIds, setSnapshotIds] = createSignal<readonly string[]>(
  project.snapshots.list.map((s) => s.id),
  { equals: stringArrayEqual }
);
const [snapshotsRev, setSnapshotsRev] = createSignal(0);

const [historyRev, setHistoryRev] = createSignal(0);
const [selectionRev, setSelectionRev] = createSignal(0);
const [lastSavedAt, setLastSavedAt] = createSignal<number | undefined>(project.io.lastSavedAt);
const [canvasRenderRev, setCanvasRenderRev] = createSignal(0);

const layerSurfaceRevSignals = new Map<string, [Accessor<number>, Setter<number>]>();

function getOrCreateLayerSurfaceSignal(layerId: string): [Accessor<number>, Setter<number>] {
  let pair = layerSurfaceRevSignals.get(layerId);
  if (!pair) {
    pair = createSignal(project.layers.getSurfaceRevision(layerId));
    layerSurfaceRevSignals.set(layerId, pair);
  }
  return pair;
}

function syncLayerSurfaceRevisionSignals(): void {
  const layers = project.layers.list;
  const liveIds = new Set<string>();
  for (const layer of layers) {
    liveIds.add(layer.id);
    const rev = project.layers.getSurfaceRevision(layer.id);
    const existing = layerSurfaceRevSignals.get(layer.id);
    if (existing && existing[0]() !== rev) {
      existing[1](rev);
    }
  }
  for (const id of Array.from(layerSurfaceRevSignals.keys())) {
    if (!liveIds.has(id)) {
      layerSurfaceRevSignals.delete(id);
    }
  }
}

export {
  activeLayerId,
  canvasBackground,
  canvasRenderRev,
  canvasSize,
  historyRev,
  imageIds,
  imagesRev,
  lastSavedAt,
  layerIds,
  layerSelectionEnabled,
  layersRev,
  selectedImageId,
  selectedLayerIds,
  selectionRev,
  snapshotIds,
  snapshotsRev,
};

export function getLayerSurfaceRevision(layerId: string): number {
  const [read] = getOrCreateLayerSurfaceSignal(layerId);
  return read();
}

export function markCanvasRenderDirty(): void {
  setCanvasRenderRev((v) => v + 1);
}

project.subscribe((ev: ProjectChangeEvent) => {
  const collecting = perfCollector.isCollecting();
  const t0 = collecting ? performance.now() : 0;

  const isReset = ev.kind === 'load';
  const isStep = ev.kind === 'undo' || ev.kind === 'redo';

  batch(() => {
    if (isReset || isStep || ev.canvasSizeChanged) {
      setCanvasSize(project.canvas.size);
    }
    if (isReset || isStep || ev.backgroundChanged) {
      setCanvasBackground(project.canvas.background);
    }
    if (isReset || isStep || ev.layersChanged) {
      setLayerIds(project.layers.list.map((l) => l.id));
      setLayersRev((v) => v + 1);
      syncLayerSurfaceRevisionSignals();
    }
    if (isReset || isStep || ev.imagesChanged) {
      setImageIds(project.images.items.map((img) => img.id));
      setImagesRev((v) => v + 1);
    }
    if (isReset || ev.snapshotsChanged) {
      setSnapshotIds(project.snapshots.list.map((s) => s.id));
      setSnapshotsRev((v) => v + 1);
    }
    if (isReset || ev.historyChanged || ev.kind === 'historyClear') {
      setHistoryRev((v) => v + 1);
    }
    if (isReset || isStep || ev.selectionChanged) {
      setSelectionRev((v) => v + 1);
    }

    setActiveLayerId(project.layers.activeId);
    setLayerSelectionEnabled(project.layers.selectionEnabled);
    const nextSelected = project.layers.selectedIds;
    if (!stringSetEqual(selectedLayerIds(), nextSelected)) {
      setSelectedLayerIds(new Set(nextSelected));
    }
    setSelectedImageId(project.images.selectedId);
    setLastSavedAt(project.io.lastSavedAt);

    if (isReset || ev.layersChanged || ev.canvasSizeChanged || ev.backgroundChanged) {
      setCanvasRenderRev((v) => v + 1);
    }
  });

  if (collecting) {
    perfCollector.recordPhaseOnActiveOp('syncStore', performance.now() - t0);
  }
});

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
  markCanvasRenderDirty();
}

export function clearAllRenderOverlays(): void {
  const hadOverlay = activeStroke !== null || activeFloatingMove !== null || activePreviewPatches.length > 0;
  activeStroke = null;
  activeStrokeFinalizer = null;
  activeFloatingMove = null;
  activePreviewPatches = [];
  if (hadOverlay) {
    markCanvasRenderDirty();
  }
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

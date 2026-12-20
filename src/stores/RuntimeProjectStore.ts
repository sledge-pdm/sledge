import { CanvasInfo, ImagePoolEntry, ImagePoolState, Layer, LayerListState, NamedSnapshotV3, ProjectInfo, ProjectV3Data } from '@sledge-pdm/core';
import { Accessor, batch, createSignal, Setter } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { projectSession, type SessionChangeEvent } from '~/engine';

export type CurrentProject = ProjectV3Data;

/**
 * @description Project state projected into SolidJS Store for reactive UI rendering.
 * Canonical ownership lives in `projectSession` (~/engine).
 */
export type RuntimeProject = {
  canvas: CanvasInfo;
  layers: {
    layers: Layer[];
    state: LayerListState;
  };
  imagePool: {
    entries: ImagePoolEntry[];
    state: ImagePoolState;
  };
  project: ProjectInfo;
  snapshots: NamedSnapshotV3[];
};

const buildRuntimeProjectFromSession = (): RuntimeProject => {
  const state = projectSession.getState();
  const ui = projectSession.getUIState();
  return {
    canvas: {
      size: {
        width: state.canvasSize.width,
        height: state.canvasSize.height,
      },
    },
    layers: {
      layers: projectSession.getCoreLayers(),
      state: {
        activeLayerId: ui.activeLayerId,
        selectionEnabled: ui.selectionEnabled,
        selected: new Set<string>(ui.selectedLayerIds),
        baseLayer: { ...state.baseLayer },
      },
    },
    project: {
      thumbnailPath: ui.projectInfo.thumbnailPath,
      lastSavedPath: ui.projectInfo.lastSavedPath,
      lastSavedAt: ui.projectInfo.lastSavedAt,
      autoSnapshotEnabled: ui.projectInfo.autoSnapshotEnabled,
      autoSnapshotInterval: ui.projectInfo.autoSnapshotInterval,
    },
    snapshots: [...projectSession.getSnapshots()],
    imagePool: {
      entries: projectSession.getCoreImagePoolEntries(),
      state: {
        selectedEntryId: ui.selectedImageEntryId,
        preserveAspectRatio: ui.preserveAspectRatio,
      },
    },
  };
};

export const [projectStore, setProjectStore] = createStore<RuntimeProject>(buildRuntimeProjectFromSession());

const [sessionVersion, setSessionVersion] = createSignal(projectSession.getVersion());

/** Reactive signal that increments whenever ProjectSession updates. */
export const getSessionVersion = sessionVersion;

/** Per-layer surface revision signals so LayerPreview only re-renders when THAT layer's pixels actually changed. */
const layerSurfaceRevSignals = new Map<string, [Accessor<number>, Setter<number>]>();

function getOrCreateLayerSurfaceSignal(layerId: string): [Accessor<number>, Setter<number>] {
  let pair = layerSurfaceRevSignals.get(layerId);
  if (!pair) {
    pair = createSignal(projectSession.getLayerSurfaceRevision(layerId));
    layerSurfaceRevSignals.set(layerId, pair);
  }
  return pair;
}

function syncLayerSurfaceRevisionSignals(): void {
  const layers = projectSession.getState().layers;
  const liveIds = new Set<string>();
  for (const layer of layers) {
    liveIds.add(layer.id);
    const rev = projectSession.getLayerSurfaceRevision(layer.id);
    const existing = layerSurfaceRevSignals.get(layer.id);
    if (existing) {
      if (existing[0]() !== rev) {
        existing[1](rev);
      }
    }
  }
  for (const id of layerSurfaceRevSignals.keys()) {
    if (!liveIds.has(id)) {
      layerSurfaceRevSignals.delete(id);
    }
  }
}

/** Reactive accessor returning the surface revision number for a specific layer (for LayerPreview). */
export const getLayerSurfaceRevision = (layerId: string): number => {
  const [read] = getOrCreateLayerSurfaceSignal(layerId);
  return read();
};

/** Synchronize SolidJS `projectStore` projection from `projectSession`. */
export const syncProjectStoreFromSession = (event?: SessionChangeEvent) => {
  if (event?.kind === 'preview') {
    batch(() => {
      setProjectStore('layers', 'layers', reconcile(projectSession.getCoreLayers(), { key: 'id' }));
      setSessionVersion(projectSession.getVersion());
    });
    return;
  }

  const next = buildRuntimeProjectFromSession();
  batch(() => {
    setProjectStore('canvas', 'size', next.canvas.size);
    setProjectStore('layers', 'layers', reconcile(next.layers.layers, { key: 'id' }));
    setProjectStore('layers', 'state', next.layers.state);
    setProjectStore('imagePool', 'entries', reconcile(next.imagePool.entries, { key: 'id' }));
    setProjectStore('imagePool', 'state', next.imagePool.state);
    setProjectStore('project', next.project);
    setProjectStore('snapshots', reconcile(next.snapshots, { key: 'id' }));
    syncLayerSurfaceRevisionSignals();
    setSessionVersion(projectSession.getVersion());
  });
};

projectSession.subscribe((event) => {
  syncProjectStoreFromSession(event);
});

export const resetRuntimeProjectStore = () => {
  projectSession.resetEmpty();
};

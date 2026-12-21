import type { ImageItem, Layer, NamedSnapshot, ProjectChangeEvent, RGBA, Size2D } from '@sledge-pdm/engine';
import { Accessor, batch, createSignal, Setter } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { project } from '~/engine';

export type RuntimeProject = {
  canvas: {
    size: Size2D;
    background: RGBA;
  };
  layers: {
    layers: Layer[];
    state: {
      activeLayerId: string;
      selectionEnabled: boolean;
      selected: Set<string>;
    };
  };
  images: {
    items: ImageItem[];
    selectedId: string | undefined;
  };
  project: {
    lastSavedAt: number | undefined;
  };
  snapshots: NamedSnapshot[];
};

const cloneLayerForStore = (layer: Layer): Layer => ({
  ...layer,
  surface: {
    ...layer.surface,
    tiles: new Map(layer.surface.tiles),
  },
});

const cloneImageForStore = (item: ImageItem): ImageItem => ({
  ...item,
  base: { ...item.base },
  transform: { ...item.transform },
});

const cloneSnapshotForStore = (snapshot: NamedSnapshot): NamedSnapshot => ({
  ...snapshot,
  canvasSize: { ...snapshot.canvasSize },
  background: [snapshot.background[0], snapshot.background[1], snapshot.background[2], snapshot.background[3]],
  layers: snapshot.layers.map(cloneLayerForStore),
  selection: snapshot.selection ? { ...snapshot.selection, tiles: new Map(snapshot.selection.tiles) } : null,
  images: snapshot.images.map(cloneImageForStore),
  thumbnail: snapshot.thumbnail ? { ...snapshot.thumbnail } : undefined,
});

const buildRuntimeProject = (): RuntimeProject => {
  const bg = project.canvas.background;
  return {
    canvas: {
      size: {
        width: project.canvas.width,
        height: project.canvas.height,
      },
      background: [bg[0], bg[1], bg[2], bg[3]],
    },
    layers: {
      layers: project.layers.list.map(cloneLayerForStore),
      state: {
        activeLayerId: project.layers.activeId,
        selectionEnabled: project.layers.selectionEnabled,
        selected: new Set<string>(project.layers.selectedIds),
      },
    },
    images: {
      items: project.images.items.map(cloneImageForStore),
      selectedId: project.images.selectedId,
    },
    project: {
      lastSavedAt: project.io.lastSavedAt,
    },
    snapshots: project.snapshots.list.map(cloneSnapshotForStore),
  };
};

export const [projectStore, setProjectStore] = createStore<RuntimeProject>(buildRuntimeProject());

const [projectVersion, setProjectVersion] = createSignal(project.getVersion());

export const getProjectVersion = projectVersion;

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

export const getLayerSurfaceRevision = (layerId: string): number => {
  const [read] = getOrCreateLayerSurfaceSignal(layerId);
  return read();
};

export const syncProjectStore = (_event?: ProjectChangeEvent) => {
  const next = buildRuntimeProject();
  batch(() => {
    setProjectStore('canvas', 'size', next.canvas.size);
    setProjectStore('canvas', 'background', next.canvas.background);
    setProjectStore('layers', 'layers', reconcile(next.layers.layers, { key: 'id' }));
    setProjectStore('layers', 'state', next.layers.state);
    setProjectStore('images', 'items', reconcile(next.images.items, { key: 'id' }));
    setProjectStore('images', 'selectedId', next.images.selectedId);
    setProjectStore('project', next.project);
    setProjectStore('snapshots', reconcile(next.snapshots, { key: 'id' }));
    syncLayerSurfaceRevisionSignals();
    setProjectVersion(project.getVersion());
  });
};

project.subscribe((event) => {
  syncProjectStore(event);
});

export const resetRuntimeProjectStore = () => {
  project.io.resetEmpty();
};

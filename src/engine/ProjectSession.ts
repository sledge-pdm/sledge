import {
  BaseLayer,
  BlendMode,
  collectReachableChunkIds,
  collectReachableChunkIdsFromState,
  createEmptySurface,
  gzipDeflate,
  gzipInflate,
  hexWithSharpToRGBA,
  HistoryRevisionV3,
  ImagePoolEntry,
  ImagePoolImage,
  Layer,
  LayerType,
  LoadedSledgeProject,
  NamedSnapshotV3,
  packProjectV3,
  PaletteSnapshotV3,
  ProjectImagePoolItemV3,
  ProjectInfo,
  ProjectLayerV3,
  ProjectStateV3,
  ProjectV3Data,
  ProjectV3Metadata,
  RawPixelData,
  Rect2D,
  RGBA,
  Size2D,
  SparseTileSurface,
  TILE_SIZE,
  TileId,
  TileKey,
  V3ChunkPayload,
  Vec2,
} from '@sledge-pdm/core';
import type {
  BrushStyle,
  ComposeOptions,
  ComposeStats,
  EffectSpec,
  FloatingMoveStage,
  FrascoRenderStage,
  RenderLayerSpec,
  RenderScene,
  TileFrascoEngine,
} from '@sledge-pdm/frasco';
import { v4 } from 'uuid';
import { applyCpuBrushStroke, applyEffectCpu, composeLayersCpu, renderThumbnailCpu, resizeRgbaCpu } from './CpuCompositor';
import { TileBacking } from './TileBacking';

export type SaveAssemblyPhase = 'layers' | 'history' | 'snapshots' | 'pack';

export interface SessionUIState {
  activeLayerId: string;
  selectionEnabled: boolean;
  selectedLayerIds: Set<string>;
  selectedImageEntryId: string | undefined;
  preserveAspectRatio: boolean;
  projectInfo: ProjectInfo;
}

export interface SessionChangeEvent {
  readonly kind: 'commit' | 'silent' | 'preview' | 'undo' | 'redo' | 'load' | 'ui' | 'snapshot' | 'stage' | 'historyClear';
  readonly markDirty: boolean;
  readonly selectionChanged?: boolean;
  readonly layersChanged?: boolean;
  readonly historyChanged?: boolean;
  readonly snapshotsChanged?: boolean;
  readonly imagePoolChanged?: boolean;
  readonly canvasSizeChanged?: boolean;
}

export type SessionListener = (event: SessionChangeEvent) => void;
export type PaletteChangeApplier = (updates: Array<{ palette: string; color: RGBA }>) => void;

export interface CommitMeta {
  readonly label: string;
  readonly icon?: string;
  readonly register?: boolean;
  readonly markDirty?: boolean;
  readonly paletteState?: PaletteSnapshotV3;
}

function baseLayerToRgba255(baseLayer: BaseLayer): RGBA {
  switch (baseLayer.colorMode) {
    case 'white':
      return [255, 255, 255, 255];
    case 'black':
      return [0, 0, 0, 255];
    case 'custom':
      return baseLayer.customColor ? hexWithSharpToRGBA(baseLayer.customColor) : [0, 0, 0, 0];
    case 'transparent':
    default:
      return [0, 0, 0, 0];
  }
}

function rgbaEqual(a?: RGBA, b?: RGBA): boolean {
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function clonePaletteSnapshot(p: PaletteSnapshotV3): PaletteSnapshotV3 {
  const palettes: Record<string, RGBA> = {};
  for (const [k, v] of Object.entries(p.palettes)) {
    palettes[k] = [v[0], v[1], v[2], v[3]];
  }
  return { currentPalette: p.currentPalette, palettes };
}

function createEmptyProjectState(size: Size2D = { width: 1024, height: 1024 }): ProjectStateV3 {
  return {
    canvasSize: { width: size.width, height: size.height },
    baseLayer: { colorMode: 'transparent' },
    layers: [],
    selection: null,
    imagePool: [],
  };
}

function createInitialRevision(state: ProjectStateV3, label = 'Initial'): HistoryRevisionV3 {
  return {
    id: `rev_${v4()}`,
    timestamp: Date.now(),
    label,
    state,
  };
}

function defaultProjectInfo(): ProjectInfo {
  return {
    thumbnailPath: undefined,
    lastSavedPath: undefined,
    lastSavedAt: undefined,
    autoSnapshotEnabled: false,
    autoSnapshotInterval: 60,
  };
}

/**
 * Canonical single-source-of-truth project session for sledge V3.
 * Owns immutable ProjectStateV3, Git-style ProjectTimeline, NamedSnapshots,
 * active exclusive FrascoRenderStage, and unified CPU+GPU TileBacking.
 *
 * Intentionally has ZERO imports from ~/stores, ~/features, or ~/components
 * so the dependency graph stays strictly acyclic.
 */
export class ProjectSession {
  readonly tileBacking = new TileBacking();

  private timeline: HistoryRevisionV3[] = [createInitialRevision(createEmptyProjectState())];
  private cursor = 0;
  private snapshots: NamedSnapshotV3[] = [];
  private metadata: ProjectV3Metadata = { sledgeVersion: '0.0.0' };
  private uiState: SessionUIState = {
    activeLayerId: '',
    selectionEnabled: false,
    selectedLayerIds: new Set<string>(),
    selectedImageEntryId: undefined,
    preserveAspectRatio: true,
    projectInfo: defaultProjectInfo(),
  };

  private stage: FrascoRenderStage = { kind: 'idle' };
  /** Ephemeral layer-property preview (e.g. opacity slider drag) that avoids per-tick GC and history churn. */
  private previewLayers: ProjectLayerV3[] | null = null;
  private cpuStrokePoints: Vec2[] = [];
  private floatingStageSeq = 1;
  private version = 0;
  private readonly layerSurfaceRef = new Map<string, SparseTileSurface>();
  private readonly layerSurfaceRev = new Map<string, number>();
  private readonly activeExportPinSets = new Set<ReadonlySet<string>>();

  private readonly listeners = new Set<SessionListener>();
  private paletteApplier?: PaletteChangeApplier;
  private maxHistoryGetter: () => number = () => 50;
  private maxLayerCountGetter: () => number = () => 64;

  // ============================================================================
  // Hooks & Subscriptions (called once by ~/stores bridge)
  // ============================================================================

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setPaletteApplier(fn: PaletteChangeApplier): void {
    this.paletteApplier = fn;
  }

  setMaxHistoryGetter(fn: () => number): void {
    this.maxHistoryGetter = fn;
  }

  setMaxLayerCountGetter(fn: () => number): void {
    this.maxLayerCountGetter = fn;
  }

  private emit(event: SessionChangeEvent): void {
    this.version++;
    this.refreshLayerSurfaceRevisions();
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private refreshLayerSurfaceRevisions(): void {
    const layers = this.getState().layers;
    const liveIds = new Set<string>();
    for (const layer of layers) {
      liveIds.add(layer.id);
      const prev = this.layerSurfaceRef.get(layer.id);
      if (prev !== layer.surface) {
        this.layerSurfaceRef.set(layer.id, layer.surface);
        this.layerSurfaceRev.set(layer.id, (this.layerSurfaceRev.get(layer.id) ?? 0) + 1);
      }
    }
    for (const id of this.layerSurfaceRef.keys()) {
      if (!liveIds.has(id)) {
        this.layerSurfaceRef.delete(id);
        this.layerSurfaceRev.delete(id);
      }
    }
  }

  getVersion(): number {
    return this.version;
  }

  getLayerSurfaceRevision(layerId: string): number {
    return this.layerSurfaceRev.get(layerId) ?? 0;
  }

  // ============================================================================
  // Read Accessors
  // ============================================================================

  getCommittedState(): ProjectStateV3 {
    return this.timeline[this.cursor].state;
  }

  getState(): ProjectStateV3 {
    const committed = this.timeline[this.cursor].state;
    return this.previewLayers ? { ...committed, layers: this.previewLayers } : committed;
  }

  hasLayerPropsPreview(): boolean {
    return this.previewLayers !== null;
  }

  getCurrentRevision(): HistoryRevisionV3 {
    return this.timeline[this.cursor];
  }

  getTimeline(): readonly HistoryRevisionV3[] {
    return this.timeline;
  }

  getCursor(): number {
    return this.cursor;
  }

  /** Revisions from oldest undoable to most recent (matches legacy undoStack ordering). */
  getUndoRevisions(): HistoryRevisionV3[] {
    return this.timeline.slice(1, this.cursor + 1);
  }

  /** Revisions from oldest undone to most recently undone (matches legacy redoStack ordering). */
  getRedoRevisions(): HistoryRevisionV3[] {
    return this.timeline.slice(this.cursor + 1).reverse();
  }

  getSnapshots(): readonly NamedSnapshotV3[] {
    return this.snapshots;
  }

  getMetadata(): ProjectV3Metadata {
    return this.metadata;
  }

  getUIState(): SessionUIState {
    return this.uiState;
  }

  getStage(): FrascoRenderStage {
    return this.stage;
  }

  getEngine(): TileFrascoEngine | undefined {
    return this.tileBacking.getEngine();
  }

  getLayer(layerId: string): ProjectLayerV3 | undefined {
    return this.getState().layers.find((l) => l.id === layerId);
  }

  /** Convert internal V3 layer metadata to legacy core `Layer` shape for SolidJS UI store projection. */
  getCoreLayers(): Layer[] {
    return this.getState().layers.map((l) => ({
      id: l.id,
      name: l.name,
      type: l.type,
      enabled: l.visible,
      opacity: l.opacity,
      mode: l.blendMode,
      cutFreeze: l.cutFreeze,
    }));
  }

  /** Convert internal V3 imagePool items to legacy core `ImagePoolEntry` array for UI projection. */
  getCoreImagePoolEntries(): ImagePoolEntry[] {
    return this.getState().imagePool.map((item) => ({
      id: item.id,
      descriptionName: item.name,
      base: { width: item.base.width, height: item.base.height },
      transform: { ...item.transform },
      opacity: item.opacity,
      visible: item.visible,
    }));
  }

  /** Build legacy `Map<entryId, ImagePoolImage>` view from content-addressed blobs for ImagePool UI. */
  getCoreImagePoolImages(): Map<string, ImagePoolImage> {
    const map = new Map<string, ImagePoolImage>();
    for (const item of this.getState().imagePool) {
      const raw = this.tileBacking.getBlobBytes(item.blobId);
      if (!raw) continue;
      map.set(item.id, {
        mimeType: item.mimeType,
        deflatedBuffer: gzipDeflate(raw),
      });
    }
    return map;
  }

  getImagePoolItemBytes(entryId: string): { bytes: Uint8Array; mimeType: ProjectImagePoolItemV3['mimeType'] } | undefined {
    const item = this.getState().imagePool.find((e) => e.id === entryId);
    if (!item) return undefined;
    const bytes = this.tileBacking.getBlobBytes(item.blobId);
    if (!bytes) return undefined;
    return { bytes, mimeType: item.mimeType };
  }

  // ============================================================================
  // WebGL2 Engine Lifecycle & Rendering
  // ============================================================================

  attachEngine(engine: TileFrascoEngine): void {
    this.tileBacking.attachEngine(engine);
  }

  detachEngine(): void {
    this.cancelStage();
    this.tileBacking.detachEngine(this.collectReachableIds());
  }

  handleContextLost(): void {
    const engine = this.tileBacking.getEngine();
    if (this.stage.kind === 'stroke') {
      this.stage = { kind: 'idle' };
      this.cpuStrokePoints = [];
      this.emit({ kind: 'stage', markDirty: false });
    } else if (this.stage.kind === 'floatingMove') {
      this.stage.floatingTexture = undefined;
    }
    engine?.handleContextLost();
  }

  handleContextRestored(): void {
    const engine = this.tileBacking.getEngine();
    engine?.handleContextRestored();
  }

  buildRenderScene(options?: { includeBaseLayer?: boolean; layersOverride?: readonly ProjectLayerV3[]; baseColorOverride?: RGBA }): RenderScene {
    const state = this.getState();
    const maxLayers = Math.max(1, this.maxLayerCountGetter());
    const sourceLayers = options?.layersOverride ?? state.layers;
    const capped = sourceLayers.slice(0, maxLayers);
    const renderLayers: RenderLayerSpec[] = capped.map((l) => ({
      id: l.id,
      visible: l.visible,
      opacity: l.opacity,
      blendMode: l.blendMode,
      surface: l.surface,
    }));

    const baseColor = options?.baseColorOverride ?? (options?.includeBaseLayer === false ? [0, 0, 0, 0] : baseLayerToRgba255(state.baseLayer));

    return {
      canvasSize: state.canvasSize,
      baseColor,
      layers: renderLayers,
      stage: this.stage,
    };
  }

  private collectVisiblePinnedTileIds(layersOverride?: readonly ProjectLayerV3[]): Set<TileId> {
    const state = this.getState();
    const layers = layersOverride ?? state.layers;
    const pinned = new Set<TileId>();
    for (const layer of layers) {
      if (!layer.visible) continue;
      for (const tid of layer.surface.tiles.values()) pinned.add(tid);
    }
    if (this.stage.kind === 'stroke' && this.stage.selectionMask) {
      for (const tid of this.stage.selectionMask.tiles.values()) pinned.add(tid);
    } else if (this.stage.kind === 'floatingMove') {
      for (const tid of this.stage.liftedMask.tiles.values()) pinned.add(tid);
    } else if (this.stage.kind === 'effectPreview') {
      for (const tid of this.stage.previewSurface.tiles.values()) pinned.add(tid);
    }
    return pinned;
  }

  render(options?: ComposeOptions & { includeBaseLayer?: boolean }): ComposeStats | undefined {
    const engine = this.tileBacking.getEngine();
    if (!engine || engine.getGL().isContextLost()) return undefined;
    const state = this.getState();
    if (state.canvasSize.width <= 0 || state.canvasSize.height <= 0) return undefined;
    const scene = this.buildRenderScene({ includeBaseLayer: options?.includeBaseLayer });
    let pinned = options?.pinnedIds;
    if (!pinned) {
      const set = new Set<TileId>();
      for (const layer of scene.layers) {
        if (!layer.visible) continue;
        for (const tid of layer.surface.tiles.values()) set.add(tid);
      }
      if (scene.stage.kind === 'stroke' && scene.stage.selectionMask) {
        for (const tid of scene.stage.selectionMask.tiles.values()) set.add(tid);
      } else if (scene.stage.kind === 'floatingMove') {
        for (const tid of scene.stage.liftedMask.tiles.values()) set.add(tid);
      } else if (scene.stage.kind === 'effectPreview') {
        for (const tid of scene.stage.previewSurface.tiles.values()) set.add(tid);
      }
      pinned = set;
    }
    return engine.compose(scene, {
      useCompositeCache: options?.useCompositeCache ?? true,
      visibleRect: options?.visibleRect,
      pinnedIds: pinned,
    });
  }

  // ============================================================================
  // Project Initialization & Loading (Non-destructive swap)
  // ============================================================================

  resetEmpty(canvasSize: Size2D = { width: 1024, height: 1024 }): void {
    this.previewLayers = null;
    this.cancelStage();
    this.tileBacking.clear();
    const state = createEmptyProjectState(canvasSize);
    this.timeline = [createInitialRevision(state, 'New Project')];
    this.cursor = 0;
    this.snapshots = [];
    this.metadata = { sledgeVersion: '0.0.0' };
    this.uiState = {
      activeLayerId: '',
      selectionEnabled: false,
      selectedLayerIds: new Set<string>(),
      selectedImageEntryId: undefined,
      preserveAspectRatio: true,
      projectInfo: defaultProjectInfo(),
    };
    this.emit({
      kind: 'load',
      markDirty: false,
      layersChanged: true,
      selectionChanged: true,
      historyChanged: true,
      snapshotsChanged: true,
      imagePoolChanged: true,
      canvasSizeChanged: true,
    });
  }

  initNewProject(canvasSize: Size2D, options?: { sledgeVersion?: string; initialLayerName?: string }): void {
    this.previewLayers = null;
    this.cancelStage();
    this.tileBacking.clear();
    const firstLayer: ProjectLayerV3 = {
      id: v4(),
      name: options?.initialLayerName ?? 'layer 1',
      type: LayerType.Dot,
      visible: true,
      opacity: 1,
      blendMode: BlendMode.normal,
      cutFreeze: false,
      surface: createEmptySurface('rgba8'),
    };
    const state: ProjectStateV3 = {
      canvasSize: { width: canvasSize.width, height: canvasSize.height },
      baseLayer: { colorMode: 'transparent' },
      layers: [firstLayer],
      selection: null,
      imagePool: [],
    };
    this.timeline = [createInitialRevision(state, 'New Project')];
    this.cursor = 0;
    this.snapshots = [];
    this.metadata = {
      sledgeVersion: options?.sledgeVersion ?? '0.0.0',
      activeLayerId: firstLayer.id,
      selectedLayerIds: [],
      imagePoolPreserveAspectRatio: true,
    };
    this.uiState = {
      activeLayerId: firstLayer.id,
      selectionEnabled: false,
      selectedLayerIds: new Set<string>(),
      selectedImageEntryId: undefined,
      preserveAspectRatio: true,
      projectInfo: defaultProjectInfo(),
    };
    this.emit({
      kind: 'load',
      markDirty: false,
      layersChanged: true,
      selectionChanged: true,
      historyChanged: true,
      snapshotsChanged: true,
      imagePoolChanged: true,
      canvasSizeChanged: true,
    });
  }

  /**
   * Swap in a fully decoded LoadedSledgeProject (V3 or imported V0/V1/V2).
   * Always called AFTER decoding/validation succeeds so failed loads never destroy the open project.
   */
  loadProject(loaded: LoadedSledgeProject): void {
    this.previewLayers = null;
    this.cancelStage();
    this.tileBacking.clear();

    for (const [id, chunk] of loaded.chunks.entries()) {
      this.tileBacking.registerChunk(id, chunk);
    }

    const timeline = loaded.data.timeline.length > 0 ? [...loaded.data.timeline] : [createInitialRevision(createEmptyProjectState())];
    const cursor = Math.max(0, Math.min(loaded.data.cursor, timeline.length - 1));
    const currentState = timeline[cursor].state;

    this.timeline = timeline;
    this.cursor = cursor;
    this.snapshots = [...loaded.data.snapshots];
    this.metadata = { ...loaded.data.metadata };

    const meta = loaded.data.metadata;
    const validLayerIds = new Set(currentState.layers.map((l) => l.id));
    const activeLayerId = meta.activeLayerId && validLayerIds.has(meta.activeLayerId) ? meta.activeLayerId : (currentState.layers[0]?.id ?? '');
    const selectedLayerIds = new Set((meta.selectedLayerIds ?? []).filter((id) => validLayerIds.has(id)));

    this.uiState = {
      activeLayerId,
      selectionEnabled: loaded.legacyLayerListState?.selectionEnabled ?? selectedLayerIds.size > 0,
      selectedLayerIds,
      selectedImageEntryId: loaded.legacyImagePoolState?.selectedEntryId,
      preserveAspectRatio: meta.imagePoolPreserveAspectRatio ?? loaded.legacyImagePoolState?.preserveAspectRatio ?? true,
      projectInfo: {
        thumbnailPath: loaded.legacyProjectInfo?.thumbnailPath,
        lastSavedPath: loaded.legacyProjectInfo?.lastSavedPath,
        lastSavedAt: meta.lastSavedAt ? new Date(meta.lastSavedAt) : loaded.legacyProjectInfo?.lastSavedAt,
        autoSnapshotEnabled: meta.autoSnapshotEnabled ?? loaded.legacyProjectInfo?.autoSnapshotEnabled ?? false,
        autoSnapshotInterval: meta.autoSnapshotInterval ?? loaded.legacyProjectInfo?.autoSnapshotInterval ?? 60,
      },
    };

    this.collectGarbage();
    this.emit({
      kind: 'load',
      markDirty: false,
      layersChanged: true,
      selectionChanged: true,
      historyChanged: true,
      snapshotsChanged: true,
      imagePoolChanged: true,
      canvasSizeChanged: true,
    });
  }

  /**
   * Direct test/helper initializer: replace the current project state with specified layers and canvasSize.
   */
  resetWithLayers(layers: Array<Layer & { rgba?: RawPixelData }>, canvasSize: Size2D, baseLayer?: BaseLayer): void {
    this.previewLayers = null;
    this.cancelStage();
    this.tileBacking.clear();

    const accumulatedPinned = new Set<TileId>();
    const v3Layers: ProjectLayerV3[] = layers.map((l) => {
      const surface = l.rgba ? this.tileBacking.tileizeRgba(l.rgba, canvasSize, { pinnedIds: accumulatedPinned }) : createEmptySurface('rgba8');
      for (const tid of surface.tiles.values()) accumulatedPinned.add(tid);
      return {
        id: l.id,
        name: l.name,
        type: l.type,
        visible: l.enabled,
        opacity: l.opacity,
        blendMode: l.mode,
        cutFreeze: l.cutFreeze,
        surface,
      };
    });

    const state: ProjectStateV3 = {
      canvasSize: { width: canvasSize.width, height: canvasSize.height },
      baseLayer: baseLayer ? { ...baseLayer } : { colorMode: 'transparent' },
      layers: v3Layers,
      selection: null,
      imagePool: [],
    };
    this.timeline = [createInitialRevision(state, 'Initial')];
    this.cursor = 0;
    this.snapshots = [];
    this.uiState = {
      activeLayerId: v3Layers[0]?.id ?? '',
      selectionEnabled: false,
      selectedLayerIds: new Set<string>(),
      selectedImageEntryId: undefined,
      preserveAspectRatio: true,
      projectInfo: defaultProjectInfo(),
    };
    this.emit({
      kind: 'load',
      markDirty: false,
      layersChanged: true,
      selectionChanged: true,
      historyChanged: true,
      snapshotsChanged: true,
      imagePoolChanged: true,
      canvasSizeChanged: true,
    });
  }

  // ============================================================================
  // Timeline Commit, Undo, Redo & Color Undo
  // ============================================================================

  canUndo(): boolean {
    return this.cursor > 0;
  }

  canRedo(): boolean {
    return this.cursor < this.timeline.length - 1;
  }

  clearHistory(): void {
    this.previewLayers = null;
    const current = this.timeline[this.cursor];
    this.timeline = [{ ...current, id: `rev_${v4()}`, label: 'Initial' }];
    this.cursor = 0;
    this.collectGarbage();
    this.emit({ kind: 'historyClear', markDirty: false, historyChanged: true });
  }

  /**
   * Commit a new immutable ProjectStateV3 (or mutate current revision in-place when register === false).
   */
  commit(
    nextState: ProjectStateV3,
    meta: CommitMeta,
    flags?: Partial<Pick<SessionChangeEvent, 'layersChanged' | 'selectionChanged' | 'imagePoolChanged' | 'canvasSizeChanged'>>
  ): void {
    this.previewLayers = null;
    const prevState = this.getState();
    const register = meta.register !== false;
    const markDirty = meta.markDirty ?? true;

    if (!register) {
      const cur = this.timeline[this.cursor];
      this.timeline[this.cursor] = { ...cur, state: nextState };
      this.ensureValidUIState(nextState);
      this.collectGarbage();
      this.emit({
        kind: 'silent',
        markDirty: meta.markDirty ?? false,
        layersChanged: flags?.layersChanged ?? prevState.layers !== nextState.layers,
        selectionChanged: flags?.selectionChanged ?? prevState.selection !== nextState.selection,
        imagePoolChanged: flags?.imagePoolChanged ?? prevState.imagePool !== nextState.imagePool,
        canvasSizeChanged:
          flags?.canvasSizeChanged ??
          (prevState.canvasSize.width !== nextState.canvasSize.width || prevState.canvasSize.height !== nextState.canvasSize.height),
      });
      return;
    }

    // Drop redo branch
    if (this.cursor < this.timeline.length - 1) {
      this.timeline = this.timeline.slice(0, this.cursor + 1);
    }

    const rev: HistoryRevisionV3 = {
      id: `rev_${v4()}`,
      timestamp: Date.now(),
      label: meta.label,
      icon: meta.icon,
      state: nextState,
      paletteState: meta.paletteState ? clonePaletteSnapshot(meta.paletteState) : undefined,
    };
    this.timeline.push(rev);
    this.cursor = this.timeline.length - 1;

    const maxHistory = Math.max(1, Math.floor(this.maxHistoryGetter()));
    const excess = this.timeline.length - 1 - maxHistory;
    if (excess > 0) {
      this.timeline.splice(0, excess);
      this.cursor = Math.max(0, this.cursor - excess);
    }

    this.ensureValidUIState(nextState);
    this.collectGarbage();
    this.emit({
      kind: 'commit',
      markDirty,
      historyChanged: true,
      layersChanged: flags?.layersChanged ?? prevState.layers !== nextState.layers,
      selectionChanged: flags?.selectionChanged ?? prevState.selection !== nextState.selection,
      imagePoolChanged: flags?.imagePoolChanged ?? prevState.imagePool !== nextState.imagePool,
      canvasSizeChanged:
        flags?.canvasSizeChanged ??
        (prevState.canvasSize.width !== nextState.canvasSize.width || prevState.canvasSize.height !== nextState.canvasSize.height),
    });
  }

  /**
   * Commit a state transition that was previewed via silent updates (`register: false`),
   * e.g., opacity slider drag or ImagePool frame drag.
   */
  commitFromBaseline(baselineState: ProjectStateV3, meta: Omit<CommitMeta, 'register'>): void {
    const afterState = this.getState();
    const cur = this.timeline[this.cursor];
    this.timeline[this.cursor] = { ...cur, state: baselineState };
    this.commit(afterState, { ...meta, register: true });
  }

  /**
   * Record a palette color change in the unified timeline (preserving exact sledge Color Undo behavior).
   */
  recordColorChange(
    palette: string,
    oldColor: RGBA,
    newColor: RGBA,
    currentPalettes: Readonly<Record<string, RGBA>>,
    currentPaletteName: string,
    label: string,
    icon = '/assets/icons/actions/color_change.png'
  ): void {
    if (rgbaEqual(oldColor, newColor)) return;

    const beforePalettes: Record<string, RGBA> = {};
    const afterPalettes: Record<string, RGBA> = {};
    for (const [k, v] of Object.entries(currentPalettes)) {
      beforePalettes[k] = [v[0], v[1], v[2], v[3]];
      afterPalettes[k] = [v[0], v[1], v[2], v[3]];
    }
    beforePalettes[palette] = [oldColor[0], oldColor[1], oldColor[2], oldColor[3]];
    afterPalettes[palette] = [newColor[0], newColor[1], newColor[2], newColor[3]];

    const beforeSnap: PaletteSnapshotV3 = { currentPalette: currentPaletteName, palettes: beforePalettes };
    const afterSnap: PaletteSnapshotV3 = { currentPalette: currentPaletteName, palettes: afterPalettes };

    // Stamp the revision immediately before this color change with `beforeSnap` so Undo restores `oldColor`.
    const cur = this.timeline[this.cursor];
    this.timeline[this.cursor] = { ...cur, paletteState: beforeSnap };

    this.commit(this.getState(), {
      label,
      icon,
      register: true,
      paletteState: afterSnap,
    });
  }

  undo(): boolean {
    if (!this.canUndo()) return false;
    return this.jumpToRevision(this.cursor - 1);
  }

  redo(): boolean {
    if (!this.canRedo()) return false;
    return this.jumpToRevision(this.cursor + 1);
  }

  /**
   * Jump directly to any revision index on the timeline in O(1) state swap + single render/UI emit.
   * Replays intermediate palette snapshots so Color Undo stays identical to stepping one-by-one.
   */
  jumpToRevision(targetIndex: number): boolean {
    if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= this.timeline.length) return false;
    if (targetIndex === this.cursor) return false;

    this.previewLayers = null;
    const prevCursor = this.cursor;
    const fromRev = this.timeline[prevCursor];
    const kind: 'undo' | 'redo' = targetIndex < prevCursor ? 'undo' : 'redo';

    if (this.paletteApplier) {
      const step = targetIndex > prevCursor ? 1 : -1;
      const paletteUpdates = new Map<string, RGBA>();
      for (let i = prevCursor; i !== targetIndex; i += step) {
        const curRev = this.timeline[i];
        const nextRev = this.timeline[i + step];
        if (curRev.paletteState && nextRev.paletteState) {
          for (const [palette, toColor] of Object.entries(nextRev.paletteState.palettes)) {
            const fromColor = curRev.paletteState.palettes[palette];
            if (!rgbaEqual(fromColor, toColor)) {
              paletteUpdates.set(palette, [toColor[0], toColor[1], toColor[2], toColor[3]]);
            }
          }
        }
      }
      if (paletteUpdates.size > 0) {
        this.paletteApplier(Array.from(paletteUpdates.entries()).map(([palette, color]) => ({ palette, color })));
      }
    }

    this.cursor = targetIndex;
    const toRev = this.timeline[this.cursor];
    this.ensureValidUIState(toRev.state);
    this.emit({
      kind,
      markDirty: true,
      historyChanged: true,
      layersChanged: fromRev.state.layers !== toRev.state.layers || fromRev.state.baseLayer !== toRev.state.baseLayer,
      selectionChanged: fromRev.state.selection !== toRev.state.selection,
      imagePoolChanged: fromRev.state.imagePool !== toRev.state.imagePool,
      canvasSizeChanged:
        fromRev.state.canvasSize.width !== toRev.state.canvasSize.width || fromRev.state.canvasSize.height !== toRev.state.canvasSize.height,
    });
    return true;
  }

  private ensureValidUIState(state: ProjectStateV3): void {
    const ids = new Set(state.layers.map((l) => l.id));
    if (!ids.has(this.uiState.activeLayerId)) {
      this.uiState.activeLayerId = state.layers[0]?.id ?? '';
    }
    for (const id of Array.from(this.uiState.selectedLayerIds)) {
      if (!ids.has(id)) this.uiState.selectedLayerIds.delete(id);
    }
    if (this.uiState.selectedImageEntryId && !state.imagePool.some((e) => e.id === this.uiState.selectedImageEntryId)) {
      this.uiState.selectedImageEntryId = undefined;
    }
  }

  // ============================================================================
  // UI State Mutators (non-history view metadata)
  // ============================================================================

  setActiveLayerId(layerId: string): void {
    if (this.uiState.activeLayerId === layerId) return;
    if (layerId && !this.getLayer(layerId)) return;
    this.uiState.activeLayerId = layerId;
    this.emit({ kind: 'ui', markDirty: false });
  }

  setLayerSelectionUI(selectionEnabled: boolean, selectedLayerIds: Set<string>): void {
    this.uiState.selectionEnabled = selectionEnabled;
    this.uiState.selectedLayerIds = new Set(selectedLayerIds);
    this.emit({ kind: 'ui', markDirty: false });
  }

  setSelectedImageEntryId(entryId: string | undefined): void {
    this.uiState.selectedImageEntryId = entryId;
    this.emit({ kind: 'ui', markDirty: false });
  }

  setImagePoolPreserveAspectRatio(preserve: boolean): void {
    this.uiState.preserveAspectRatio = preserve;
    this.emit({ kind: 'ui', markDirty: false });
  }

  updateProjectInfo(patch: Partial<ProjectInfo>): void {
    this.uiState.projectInfo = { ...this.uiState.projectInfo, ...patch };
    this.emit({ kind: 'ui', markDirty: false });
  }

  // ============================================================================
  // Layer Operations (all atomic immutable ProjectStateV3 transitions)
  // ============================================================================

  addLayer(
    index: number,
    props: {
      id?: string;
      name: string;
      type?: LayerType;
      visible?: boolean;
      opacity?: number;
      blendMode?: BlendMode;
      cutFreeze?: boolean;
    },
    options?: {
      initImage?: RawPixelData;
      initSurface?: SparseTileSurface;
      register?: boolean;
      activate?: boolean;
      label?: string;
      icon?: string;
    }
  ): ProjectLayerV3 {
    const state = this.getState();
    const surface = options?.initSurface
      ? options.initSurface
      : options?.initImage
        ? this.tileBacking.tileizeRgba(options.initImage, state.canvasSize)
        : createEmptySurface('rgba8');

    const newLayer: ProjectLayerV3 = {
      id: props.id ?? v4(),
      name: props.name,
      type: props.type ?? LayerType.Dot,
      visible: props.visible ?? true,
      opacity: props.opacity ?? 1,
      blendMode: props.blendMode ?? BlendMode.normal,
      cutFreeze: props.cutFreeze ?? false,
      surface,
    };

    const nextLayers = [...state.layers];
    const clampedIndex = Math.max(0, Math.min(index, nextLayers.length));
    nextLayers.splice(clampedIndex, 0, newLayer);

    if (options?.activate !== false) {
      this.uiState.activeLayerId = newLayer.id;
    }

    this.commit(
      { ...state, layers: nextLayers },
      {
        label: options?.label ?? `add layer / ${newLayer.name}`,
        icon: options?.icon ?? '/assets/icons/actions/layer.png',
        register: options?.register,
      },
      { layersChanged: true }
    );
    return newLayer;
  }

  removeLayer(layerId: string, options?: { register?: boolean; preserveActive?: boolean; label?: string; icon?: string }): boolean {
    const state = this.getState();
    if (state.layers.length <= 1) return false;
    const index = state.layers.findIndex((l) => l.id === layerId);
    if (index < 0) return false;

    const removed = state.layers[index];
    const nextLayers = state.layers.filter((l) => l.id !== layerId);
    if (!options?.preserveActive && this.uiState.activeLayerId === layerId) {
      const newActiveIndex = index === 0 ? 0 : index - 1;
      this.uiState.activeLayerId = nextLayers[newActiveIndex]?.id ?? nextLayers[0]?.id ?? '';
    }
    this.uiState.selectedLayerIds.delete(layerId);

    this.commit(
      { ...state, layers: nextLayers },
      {
        label: options?.label ?? `remove layer / ${removed.name}`,
        icon: options?.icon ?? '/assets/icons/actions/layer.png',
        register: options?.register,
      },
      { layersChanged: true }
    );
    return true;
  }

  reorderLayers(afterOrder: string[], options?: { register?: boolean; label?: string; icon?: string }): boolean {
    const state = this.getState();
    const byId = new Map(state.layers.map((l) => [l.id, l]));
    const nextLayers: ProjectLayerV3[] = [];
    for (const id of afterOrder) {
      const layer = byId.get(id);
      if (layer) nextLayers.push(layer);
    }
    if (nextLayers.length !== state.layers.length) return false;
    if (nextLayers.every((l, i) => l.id === state.layers[i].id)) return false;

    this.commit(
      { ...state, layers: nextLayers },
      {
        label: options?.label ?? 'reorder layer',
        icon: options?.icon ?? '/assets/icons/actions/layer.png',
        register: options?.register,
      },
      { layersChanged: true }
    );
    return true;
  }

  setLayerProps(
    layerId: string,
    patch: Partial<Pick<ProjectLayerV3, 'name' | 'type' | 'visible' | 'opacity' | 'blendMode' | 'cutFreeze'>>,
    options?: { register?: boolean; label?: string; icon?: string }
  ): boolean {
    const state = this.getState();
    const idx = state.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return false;
    const prev = state.layers[idx];
    const next: ProjectLayerV3 = { ...prev, ...patch };
    if (
      prev.name === next.name &&
      prev.type === next.type &&
      prev.visible === next.visible &&
      prev.opacity === next.opacity &&
      prev.blendMode === next.blendMode &&
      prev.cutFreeze === next.cutFreeze
    ) {
      return false;
    }

    const nextLayers = state.layers.map((l, i) => (i === idx ? next : l));
    this.commit(
      { ...state, layers: nextLayers },
      {
        label: options?.label ?? `${prev.name} / props change`,
        icon: options?.icon ?? '/assets/icons/actions/layer.png',
        register: options?.register,
      },
      { layersChanged: true }
    );
    return true;
  }

  /**
   * Ephemeral layer-property preview (e.g. live opacity slider drag).
   * Zero history commits, zero GC sweeps, and lightweight UI sync until commitLayerPropsPreview().
   */
  setLayerPropsPreview(
    layerId: string,
    patch: Partial<Pick<ProjectLayerV3, 'name' | 'type' | 'visible' | 'opacity' | 'blendMode' | 'cutFreeze'>>
  ): boolean {
    const committed = this.getCommittedState();
    const baseLayers = this.previewLayers ?? committed.layers;
    const idx = baseLayers.findIndex((l) => l.id === layerId);
    if (idx < 0) return false;
    const prev = baseLayers[idx];
    const next: ProjectLayerV3 = { ...prev, ...patch };
    if (
      prev.name === next.name &&
      prev.type === next.type &&
      prev.visible === next.visible &&
      prev.opacity === next.opacity &&
      prev.blendMode === next.blendMode &&
      prev.cutFreeze === next.cutFreeze
    ) {
      return false;
    }

    this.previewLayers = baseLayers.map((l, i) => (i === idx ? next : l));
    this.emit({ kind: 'preview', markDirty: false, layersChanged: true });
    return true;
  }

  /** Commit the active ephemeral layer-property preview as a single history revision. */
  commitLayerPropsPreview(label?: string, icon = '/assets/icons/actions/layer.png'): boolean {
    const preview = this.previewLayers;
    if (!preview) return false;
    this.previewLayers = null;

    const committed = this.getCommittedState();
    let changedLayerName: string | undefined;
    for (let i = 0; i < preview.length; i++) {
      const a = committed.layers[i];
      const b = preview[i];
      if (
        !a ||
        a.id !== b.id ||
        a.name !== b.name ||
        a.type !== b.type ||
        a.visible !== b.visible ||
        a.opacity !== b.opacity ||
        a.blendMode !== b.blendMode ||
        a.cutFreeze !== b.cutFreeze
      ) {
        changedLayerName = b.name;
        break;
      }
    }

    if (!changedLayerName) {
      this.emit({ kind: 'preview', markDirty: false, layersChanged: true });
      return false;
    }

    this.commit(
      { ...committed, layers: preview },
      {
        label: label ?? `${changedLayerName} / props change`,
        icon,
        register: true,
      },
      { layersChanged: true }
    );
    return true;
  }

  /** Discard any active ephemeral layer-property preview without touching history. */
  cancelLayerPropsPreview(): boolean {
    if (!this.previewLayers) return false;
    this.previewLayers = null;
    this.emit({ kind: 'preview', markDirty: false, layersChanged: true });
    return true;
  }

  replaceLayerPixels(
    layerId: string,
    rgbaTopDown: RawPixelData,
    options?: { register?: boolean; label?: string; icon?: string; dirtyRect?: Rect2D; beforeRgba?: RawPixelData }
  ): boolean {
    const state = this.getState();
    const idx = state.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return false;
    const pinnedIds = this.collectVisiblePinnedTileIds();
    const baseSurface = state.layers[idx].surface;
    const surface = options?.dirtyRect
      ? this.tileBacking.patchSurfaceRgba(baseSurface, rgbaTopDown, state.canvasSize, options.dirtyRect, { pinnedIds })
      : options?.beforeRgba
        ? this.tileBacking.patchSurfaceFromDiff(baseSurface, options.beforeRgba, rgbaTopDown, state.canvasSize, { pinnedIds })
        : this.tileBacking.tileizeRgba(rgbaTopDown, state.canvasSize, { pinnedIds });
    const nextLayers = state.layers.map((l, i) => (i === idx ? { ...l, surface } : l));
    this.commit(
      { ...state, layers: nextLayers },
      {
        label: options?.label ?? 'edit layer',
        icon: options?.icon ?? '/assets/icons/actions/layer.png',
        register: options?.register,
      },
      { layersChanged: true }
    );
    return true;
  }

  clearLayer(layerId: string, options?: { register?: boolean }): boolean {
    const state = this.getState();
    const idx = state.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return false;
    const nextLayers = state.layers.map((l, i) => (i === idx ? { ...l, surface: createEmptySurface('rgba8') } : l));
    this.commit(
      { ...state, layers: nextLayers },
      {
        label: `clear / ${state.layers[idx].name}`,
        icon: '/assets/icons/actions/clear.png',
        register: options?.register,
      },
      { layersChanged: true }
    );
    return true;
  }

  clearAllLayers(options?: { register?: boolean }): void {
    const state = this.getState();
    const nextLayers = state.layers.map((l) => ({ ...l, surface: createEmptySurface('rgba8') }));
    this.commit(
      { ...state, layers: nextLayers },
      {
        label: 'reset all layers',
        icon: '/assets/icons/actions/clear.png',
        register: options?.register ?? false,
      },
      { layersChanged: true }
    );
  }

  /** Atomic layer merge-down into a single immutable revision (replaces legacy 4-command LayerMergeSnippet). */
  mergeToBelowLayer(originId: string, targetId: string, options?: { register?: boolean }): boolean {
    const state = this.getState();
    const originIdx = state.layers.findIndex((l) => l.id === originId);
    const targetIdx = state.layers.findIndex((l) => l.id === targetId);
    if (originIdx < 0 || targetIdx < 0) return false;

    const origin = state.layers[originIdx];
    const target = state.layers[targetIdx];

    // Compose [origin, target] (top-to-bottom) over transparent backdrop
    const mergedRgba = this.composeSubsetRgbaSync([origin, target], [0, 0, 0, 0]);
    const mergedSurface = this.tileBacking.tileizeRgba(mergedRgba, state.canvasSize);

    const nextLayers = state.layers
      .filter((l) => l.id !== originId)
      .map((l) =>
        l.id === targetId
          ? {
              ...l,
              blendMode: BlendMode.normal,
              opacity: 1,
              surface: mergedSurface,
            }
          : l
      );

    if (this.uiState.activeLayerId === originId) {
      this.uiState.activeLayerId = targetId;
    }
    this.uiState.selectedLayerIds.delete(originId);

    this.commit(
      { ...state, layers: nextLayers },
      {
        label: `merge / ${origin.name} > ${target.name}`,
        icon: '/assets/icons/context_menu/merge_down.png',
        register: options?.register,
      },
      { layersChanged: true }
    );
    return true;
  }

  /** Atomic cut-paste move of a single layer to insertIndex with cutFreeze cleared (replaces CutPasteSnippet). */
  moveCutLayer(layerId: string, insertIndex: number, options?: { register?: boolean }): boolean {
    const state = this.getState();
    const currentIdx = state.layers.findIndex((l) => l.id === layerId);
    if (currentIdx < 0) return false;
    const srcLayer = state.layers[currentIdx];
    const without = state.layers.filter((l) => l.id !== layerId);
    const clampedIdx = Math.max(0, Math.min(insertIndex, without.length));
    const moved: ProjectLayerV3 = { ...srcLayer, cutFreeze: false };
    without.splice(clampedIdx, 0, moved);
    this.uiState.activeLayerId = moved.id;

    this.commit(
      { ...state, layers: without },
      {
        label: `paste cut layer / ${srcLayer.name}`,
        icon: '/assets/icons/context_menu/cut.png',
        register: options?.register,
      },
      { layersChanged: true }
    );
    return true;
  }

  setBaseLayer(baseLayer: BaseLayer): void {
    const state = this.getState();
    this.commit({ ...state, baseLayer: { ...baseLayer } }, { label: 'base layer', register: false, markDirty: true }, { layersChanged: true });
  }

  // ============================================================================
  // GPU / CPU Effects, Flip, Rotate90, Canvas Resize
  // ============================================================================

  private runEffectOnSurfaceSync(surface: SparseTileSurface, size: Size2D, spec: EffectSpec): { surface: SparseTileSurface; size: Size2D } {
    const engine = this.tileBacking.getEngine();
    if (engine && !engine.getGL().isContextLost()) {
      return engine.applyEffectToSurfaceSync(surface, size, spec);
    }
    const raw = this.tileBacking.materializeRgbaSync(surface, size);
    const res = applyEffectCpu(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), size, spec);
    return {
      surface: this.tileBacking.tileizeRgba(res.rgba, res.size),
      size: res.size,
    };
  }

  applyEffect(layerId: string, fxName: string, spec: EffectSpec, options?: { register?: boolean }): boolean {
    const state = this.getState();
    const idx = state.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return false;
    const target = state.layers[idx];
    const { surface } = this.runEffectOnSurfaceSync(target.surface, state.canvasSize, spec);
    const nextLayers = state.layers.map((l, i) => (i === idx ? { ...l, surface } : l));
    this.commit(
      { ...state, layers: nextLayers },
      {
        label: `fx / ${fxName}`,
        icon: '/assets/icons/actions/fx.png',
        register: options?.register,
      },
      { layersChanged: true }
    );
    return true;
  }

  flipLayers(layerIds: string[], options: { flipX?: boolean; flipY?: boolean; register?: boolean }): boolean {
    if (!options.flipX && !options.flipY) return false;
    const state = this.getState();
    const targetSet = new Set(layerIds);
    let changed = false;
    const nextLayers = state.layers.map((l) => {
      if (!targetSet.has(l.id)) return l;
      changed = true;
      const { surface } = this.runEffectOnSurfaceSync(l.surface, state.canvasSize, {
        kind: 'flip',
        flipX: options.flipX,
        flipY: options.flipY,
      });
      return { ...l, surface };
    });
    if (!changed) return false;

    this.commit(
      { ...state, layers: nextLayers },
      {
        label: 'fx / flip',
        icon: '/assets/icons/actions/fx.png',
        register: options.register,
      },
      { layersChanged: true }
    );
    return true;
  }

  /**
   * Atomically rotate all layers + canvasSize 90 deg CW or CCW in canvas coordinates in ONE single revision.
   * Eliminates the legacy off-by-one CanvasSizeCommand + N*Rotate90Effect history split.
   */
  rotateCanvas90(direction: 'cw' | 'ccw', options?: { register?: boolean }): boolean {
    const state = this.getState();
    const afterSize: Size2D = { width: state.canvasSize.height, height: state.canvasSize.width };
    const nextLayers = state.layers.map((l) => {
      const { surface } = this.runEffectOnSurfaceSync(l.surface, state.canvasSize, { kind: 'rotate90', direction });
      return { ...l, surface };
    });

    this.commit(
      {
        ...state,
        canvasSize: afterSize,
        layers: nextLayers,
        selection: null,
      },
      {
        label: 'rotate canvas',
        icon: direction === 'cw' ? '/assets/icons/actions/canvas_rotate_clockwise.png' : '/assets/icons/actions/canvas_rotate_counterclockwise.png',
        register: options?.register,
      },
      { layersChanged: true, selectionChanged: state.selection !== null, canvasSizeChanged: true }
    );
    return true;
  }

  /**
   * Atomically resize canvas + all layers with anchor origins in ONE single revision.
   */
  resizeCanvas(newSize: Size2D, srcOrigin: Vec2 = { x: 0, y: 0 }, destOrigin: Vec2 = { x: 0, y: 0 }, options?: { register?: boolean }): boolean {
    const state = this.getState();
    const oldSize = state.canvasSize;
    if (
      oldSize.width === newSize.width &&
      oldSize.height === newSize.height &&
      srcOrigin.x === 0 &&
      srcOrigin.y === 0 &&
      destOrigin.x === 0 &&
      destOrigin.y === 0
    ) {
      return false;
    }

    const nextLayers = state.layers.map((l) => {
      if (l.surface.tiles.size === 0) return l;
      const oldRgba = this.tileBacking.materializeRgbaSync(l.surface, oldSize);
      const resized = resizeRgbaCpu(new Uint8Array(oldRgba.buffer, oldRgba.byteOffset, oldRgba.byteLength), oldSize, newSize, srcOrigin, destOrigin);
      return { ...l, surface: this.tileBacking.tileizeRgba(resized, newSize) };
    });

    this.commit(
      {
        ...state,
        canvasSize: { width: newSize.width, height: newSize.height },
        layers: nextLayers,
        selection: null,
      },
      {
        label: `${oldSize.width}x${oldSize.height} -> ${newSize.width}x${newSize.height}`,
        icon:
          newSize.width * newSize.height >= oldSize.width * oldSize.height
            ? '/assets/icons/actions/canvas_size_bigger.png'
            : '/assets/icons/actions/canvas_size_smaller.png',
        register: options?.register,
      },
      { layersChanged: true, selectionChanged: state.selection !== null, canvasSizeChanged: true }
    );
    return true;
  }

  // ============================================================================
  // Interactive Stage: Stroke (Pen / Eraser / Shift Line Preview)
  // ============================================================================

  beginStroke(layerId: string, style: BrushStyle, selectionMask?: SparseTileSurface | null): boolean {
    if (!this.getLayer(layerId)) return false;
    this.cancelStage();
    this.cpuStrokePoints = [];
    this.stage = {
      kind: 'stroke',
      layerId,
      style: {
        shape: style.shape,
        color: [style.color[0], style.color[1], style.color[2], style.color[3]],
        size: style.size,
        opacity: style.opacity,
      },
      maskTiles: new Map<TileKey, WebGLTexture>(),
      dirtyKeys: new Set<TileKey>(),
      selectionMask: selectionMask !== undefined ? selectionMask : this.getState().selection,
    };
    this.emit({ kind: 'stage', markDirty: false });
    return true;
  }

  stampStrokePoint(pt: Vec2): void {
    if (this.stage.kind !== 'stroke') return;
    this.cpuStrokePoints.push({ x: pt.x, y: pt.y });
    const engine = this.tileBacking.getEngine();
    if (engine && !engine.getGL().isContextLost()) {
      engine.stampStrokePoint(this.stage, pt, this.getState().canvasSize);
    }
  }

  stampStrokeSegment(from: Vec2, to: Vec2): void {
    if (this.stage.kind !== 'stroke') return;
    if (this.cpuStrokePoints.length === 0) this.cpuStrokePoints.push({ x: from.x, y: from.y });
    this.cpuStrokePoints.push({ x: to.x, y: to.y });
    const engine = this.tileBacking.getEngine();
    if (engine && !engine.getGL().isContextLost()) {
      engine.stampStrokeSegment(this.stage, from, to, this.getState().canvasSize);
    }
  }

  resetStrokeMasks(): void {
    if (this.stage.kind !== 'stroke') return;
    this.cpuStrokePoints = [];
    const engine = this.tileBacking.getEngine();
    if (engine && !engine.getGL().isContextLost()) {
      engine.resetStrokeMasks(this.stage);
    }
  }

  commitStroke(label: string, icon?: string): boolean {
    if (this.stage.kind !== 'stroke') return false;
    const strokeStage = this.stage;
    const points = this.cpuStrokePoints;
    this.stage = { kind: 'idle' };
    this.cpuStrokePoints = [];

    const state = this.getState();
    const idx = state.layers.findIndex((l) => l.id === strokeStage.layerId);
    const engine = this.tileBacking.getEngine();

    if (idx < 0) {
      if (engine && !engine.getGL().isContextLost()) {
        engine.releaseStrokeStage(strokeStage);
      }
      this.emit({ kind: 'stage', markDirty: false });
      return false;
    }

    const layer = state.layers[idx];
    let nextSurface: SparseTileSurface;

    if (engine && !engine.getGL().isContextLost()) {
      if (strokeStage.maskTiles.size === 0) {
        engine.releaseStrokeStage(strokeStage);
        this.emit({ kind: 'stage', markDirty: false });
        return false;
      }
      const pinned = this.collectVisiblePinnedTileIds();
      for (const tid of layer.surface.tiles.values()) pinned.add(tid);
      if (strokeStage.selectionMask) {
        for (const tid of strokeStage.selectionMask.tiles.values()) pinned.add(tid);
      }
      const result = engine.commitStrokeToSurface(layer.surface, strokeStage, pinned);
      nextSurface = result.surface;
      // Schedule non-blocking background PBO readback for every newly painted GPU tile
      for (const created of result.createdTiles) {
        void engine.scheduleWarmReadback(created.id, created.slot).catch(() => {
          // Context loss or dispose during background readback is safe to ignore
        });
      }
    } else {
      if (points.length === 0) {
        this.emit({ kind: 'stage', markDirty: false });
        return false;
      }
      const base = this.tileBacking.materializeRgbaSync(layer.surface, state.canvasSize);
      const selMask = strokeStage.selectionMask ? this.tileBacking.materializeR8Sync(strokeStage.selectionMask, state.canvasSize, true) : undefined;
      const painted = applyCpuBrushStroke(
        new Uint8Array(base.buffer, base.byteOffset, base.byteLength),
        state.canvasSize,
        points,
        strokeStage.style,
        selMask
      );
      nextSurface = this.tileBacking.tileizeRgba(painted, state.canvasSize);
    }

    const nextLayers = state.layers.map((l, i) => (i === idx ? { ...l, surface: nextSurface } : l));
    this.commit({ ...state, layers: nextLayers }, { label, icon: icon ?? '/assets/icons/tools/pen.png', register: true }, { layersChanged: true });
    return true;
  }

  // ============================================================================
  // Interactive Stage: FloatingMove (Arbitrary R8 liftedMask + Atomic Commit)
  // ============================================================================

  beginFloatingMove(params: {
    targetLayerId: string;
    liftedMask01: Uint8Array | null;
    liftBounds: Rect2D;
    floatingPixels: Uint8ClampedArray | Uint8Array;
    floatingSize: Size2D;
    origin: Vec2;
    offset?: Vec2;
  }): boolean {
    const state = this.getState();
    if (!this.getLayer(params.targetLayerId)) return false;
    this.cancelStage();

    const liftedSurface = params.liftedMask01
      ? this.tileBacking.tileizeR8(params.liftedMask01, state.canvasSize, { normalizeTo255: true, uploadNow: true })
      : createEmptySurface('r8');

    const pixelsCopy = new Uint8Array(params.floatingPixels.byteLength);
    pixelsCopy.set(
      params.floatingPixels instanceof Uint8Array && !(params.floatingPixels instanceof Uint8ClampedArray)
        ? params.floatingPixels
        : new Uint8Array(params.floatingPixels.buffer, params.floatingPixels.byteOffset, params.floatingPixels.byteLength)
    );

    const floatingStage: FloatingMoveStage = {
      kind: 'floatingMove',
      stageId: `fm_${this.floatingStageSeq++}`,
      targetLayerId: params.targetLayerId,
      liftedMask: liftedSurface,
      liftBounds: { ...params.liftBounds },
      floatingPixels: pixelsCopy,
      floatingSize: { ...params.floatingSize },
      origin: { ...params.origin },
      offset: params.offset ? { ...params.offset } : { x: 0, y: 0 },
    };
    this.stage = floatingStage;
    this.emit({ kind: 'stage', markDirty: false });
    return true;
  }

  updateFloatingMoveOffset(offset: Vec2): void {
    if (this.stage.kind !== 'floatingMove') return;
    this.stage = {
      ...this.stage,
      offset: { x: offset.x, y: offset.y },
    };
    this.emit({ kind: 'stage', markDirty: false });
  }

  /**
   * Atomically commit the active FloatingMove stage + updated selection mask in ONE revision.
   */
  commitFloatingMove(nextSelectionMask01: Uint8Array | null, label = 'move', icon = '/assets/icons/tools/move.png'): boolean {
    if (this.stage.kind !== 'floatingMove') return false;
    const floatStage = this.stage;
    this.stage = { kind: 'idle' };

    const state = this.getState();
    const idx = state.layers.findIndex((l) => l.id === floatStage.targetLayerId);
    const engine = this.tileBacking.getEngine();

    if (idx < 0) {
      engine?.releaseFloatingStage(floatStage);
      this.collectGarbage();
      this.emit({ kind: 'stage', markDirty: false });
      return false;
    }

    const layer = state.layers[idx];
    const pinnedIds = this.collectVisiblePinnedTileIds();
    for (const tid of layer.surface.tiles.values()) pinnedIds.add(tid);
    for (const tid of floatStage.liftedMask.tiles.values()) pinnedIds.add(tid);

    let nextSurface: SparseTileSurface;
    if (engine && !engine.getGL().isContextLost()) {
      nextSurface = engine.commitFloatingToSurfaceSync(layer.surface, floatStage, state.canvasSize, pinnedIds);
    } else {
      nextSurface = this.tileBacking.commitFloatingSurfaceCpu(
        layer.surface,
        floatStage.liftedMask,
        floatStage.floatingPixels,
        floatStage.floatingSize,
        floatStage.origin,
        floatStage.offset,
        state.canvasSize
      );
    }

    let nextSelection: SparseTileSurface | null = null;
    if (nextSelectionMask01) {
      const tiled = this.tileBacking.tileizeR8(nextSelectionMask01, state.canvasSize, { normalizeTo255: true });
      if (tiled.tiles.size > 0) nextSelection = tiled;
    }

    const nextLayers = state.layers.map((l, i) => (i === idx ? { ...l, surface: nextSurface } : l));
    this.commit(
      { ...state, layers: nextLayers, selection: nextSelection },
      { label, icon, register: true },
      { layersChanged: true, selectionChanged: true }
    );
    return true;
  }

  // ============================================================================
  // Interactive Stage: Live Effect Preview & Cancel
  // ============================================================================

  setEffectPreview(layerId: string, spec: EffectSpec): boolean {
    const layer = this.getLayer(layerId);
    if (!layer) return false;
    const { surface } = this.runEffectOnSurfaceSync(layer.surface, this.getState().canvasSize, spec);
    this.stage = { kind: 'effectPreview', layerId, previewSurface: surface };
    this.emit({ kind: 'stage', markDirty: false });
    return true;
  }

  cancelStage(): boolean {
    if (this.stage.kind === 'idle') return false;
    const engine = this.tileBacking.getEngine();
    if (this.stage.kind === 'stroke') {
      if (engine && !engine.getGL().isContextLost()) {
        engine.releaseStrokeStage(this.stage);
      }
      this.cpuStrokePoints = [];
    } else if (this.stage.kind === 'floatingMove') {
      if (engine && !engine.getGL().isContextLost()) {
        engine.releaseFloatingStage(this.stage);
      }
    }
    this.stage = { kind: 'idle' };
    this.collectGarbage();
    this.emit({ kind: 'stage', markDirty: false });
    return true;
  }

  // ============================================================================
  // Selection Operations
  // ============================================================================

  getSelectionMask01(): Uint8Array | undefined {
    const state = this.getState();
    if (!state.selection || state.selection.tiles.size === 0) return undefined;
    return this.tileBacking.materializeR8Sync(state.selection, state.canvasSize, true);
  }

  setSelectionMask(mask01: Uint8Array | undefined, options?: { register?: boolean; label?: string; icon?: string }): void {
    const state = this.getState();
    let nextSelection: SparseTileSurface | null = null;
    if (mask01 && mask01.length === state.canvasSize.width * state.canvasSize.height) {
      const tiled = this.tileBacking.tileizeR8(mask01, state.canvasSize, { normalizeTo255: true });
      if (tiled.tiles.size > 0) nextSelection = tiled;
    }

    this.commit(
      { ...state, selection: nextSelection },
      {
        label: options?.label ?? 'selection change',
        icon: options?.icon ?? '/assets/icons/actions/layer.png',
        register: options?.register ?? true,
      },
      { selectionChanged: true }
    );
  }

  /** Clear pixels on `layerId` where `mask01` is non-zero in one immutable commit (dirty-tile COW). */
  deleteSelectedPixels(
    layerId: string,
    mask01: Uint8Array,
    options?: { register?: boolean; label?: string; icon?: string; returnBuffer?: boolean }
  ): Uint8ClampedArray | undefined {
    const state = this.getState();
    const idx = state.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return undefined;
    const { width, height } = state.canvasSize;
    if (mask01.length !== width * height) return undefined;

    const pinnedIds = this.collectVisiblePinnedTileIds();
    const nextSurface = this.tileBacking.deleteSelectionInSurface(state.layers[idx].surface, mask01, state.canvasSize, { pinnedIds });
    const nextLayers = state.layers.map((l, i) => (i === idx ? { ...l, surface: nextSurface } : l));
    this.commit(
      { ...state, layers: nextLayers },
      {
        label: options?.label ?? 'delete selection',
        icon: options?.icon ?? '/assets/icons/tools/rect_selection.png',
        register: options?.register ?? true,
      },
      { layersChanged: true }
    );
    if (options?.returnBuffer === false) return undefined;
    return this.tileBacking.materializeRgbaSync(nextSurface, state.canvasSize);
  }

  // ============================================================================
  // ImagePool Operations (with Content-Addressed Blobs)
  // ============================================================================

  insertImagePoolItem(
    entry: ImagePoolEntry,
    rawImageBytes: Uint8Array,
    mimeType: ProjectImagePoolItemV3['mimeType'],
    options?: { register?: boolean; index?: number; label?: string; icon?: string }
  ): ProjectImagePoolItemV3 {
    const state = this.getState();
    const blobId = this.tileBacking.registerBlob(rawImageBytes, 'raw');
    const item: ProjectImagePoolItemV3 = {
      id: entry.id,
      name: entry.descriptionName,
      blobId,
      mimeType,
      base: { width: entry.base.width, height: entry.base.height },
      transform: { ...entry.transform },
      opacity: entry.opacity,
      visible: entry.visible,
    };
    const filtered = state.imagePool.filter((e) => e.id !== entry.id);
    const insertAt = options?.index !== undefined ? Math.max(0, Math.min(options.index, filtered.length)) : filtered.length;
    filtered.splice(insertAt, 0, item);

    this.commit(
      { ...state, imagePool: filtered },
      {
        label: options?.label ?? `add image / ${entry.descriptionName ?? entry.id}`,
        icon: options?.icon ?? '/assets/icons/actions/image.png',
        register: options?.register ?? true,
      },
      { imagePoolChanged: true }
    );
    return item;
  }

  updateImagePoolItem(
    entryId: string,
    patch: Partial<Pick<ProjectImagePoolItemV3, 'name' | 'base' | 'transform' | 'opacity' | 'visible'>>,
    options?: { register?: boolean; label?: string; icon?: string }
  ): boolean {
    const state = this.getState();
    const idx = state.imagePool.findIndex((e) => e.id === entryId);
    if (idx < 0) return false;
    const prev = state.imagePool[idx];
    const next: ProjectImagePoolItemV3 = {
      ...prev,
      name: patch.name !== undefined ? patch.name : prev.name,
      base: patch.base ? { ...patch.base } : prev.base,
      transform: patch.transform ? { ...patch.transform } : prev.transform,
      opacity: patch.opacity !== undefined ? patch.opacity : prev.opacity,
      visible: patch.visible !== undefined ? patch.visible : prev.visible,
    };
    const nextPool = state.imagePool.map((e, i) => (i === idx ? next : e));
    this.commit(
      { ...state, imagePool: nextPool },
      {
        label: options?.label ?? `update image / ${next.name ?? next.id}`,
        icon: options?.icon ?? '/assets/icons/actions/image.png',
        register: options?.register ?? false,
      },
      { imagePoolChanged: true }
    );
    return true;
  }

  removeImagePoolItem(entryId: string, options?: { register?: boolean; label?: string; icon?: string }): boolean {
    const state = this.getState();
    const idx = state.imagePool.findIndex((e) => e.id === entryId);
    if (idx < 0) return false;
    const removed = state.imagePool[idx];
    const nextPool = state.imagePool.filter((e) => e.id !== entryId);
    if (this.uiState.selectedImageEntryId === entryId) {
      this.uiState.selectedImageEntryId = nextPool[idx - 1]?.id;
    }

    this.commit(
      { ...state, imagePool: nextPool },
      {
        label: options?.label ?? `remove image / ${removed.name ?? removed.id}`,
        icon: options?.icon ?? '/assets/icons/actions/image.png',
        register: options?.register ?? true,
      },
      { imagePoolChanged: true }
    );
    return true;
  }

  /**
   * Atomically convert a selection into an ImagePool item, optionally clearing the selected area
   * and clearing selection, in ONE single revision.
   */
  convertSelectionToImagePoolItem(params: {
    entry: ImagePoolEntry;
    rawImageBytes: Uint8Array;
    mimeType: ProjectImagePoolItemV3['mimeType'];
    layerId: string;
    mask01: Uint8Array;
    deleteAfter: boolean;
  }): void {
    const state = this.getState();
    const blobId = this.tileBacking.registerBlob(params.rawImageBytes, 'raw');
    const item: ProjectImagePoolItemV3 = {
      id: params.entry.id,
      name: params.entry.descriptionName,
      blobId,
      mimeType: params.mimeType,
      base: { width: params.entry.base.width, height: params.entry.base.height },
      transform: { ...params.entry.transform },
      opacity: params.entry.opacity,
      visible: params.entry.visible,
    };
    const nextPool = [...state.imagePool.filter((e) => e.id !== item.id), item];
    let nextLayers = state.layers;

    if (params.deleteAfter) {
      const idx = state.layers.findIndex((l) => l.id === params.layerId);
      if (idx >= 0) {
        const pinnedIds = this.collectVisiblePinnedTileIds();
        const nextSurface = this.tileBacking.deleteSelectionInSurface(state.layers[idx].surface, params.mask01, state.canvasSize, { pinnedIds });
        nextLayers = state.layers.map((l, i) => (i === idx ? { ...l, surface: nextSurface } : l));
      }
    }

    this.uiState.selectedImageEntryId = item.id;

    this.commit(
      { ...state, layers: nextLayers, imagePool: nextPool, selection: null },
      {
        label: params.deleteAfter ? 'convert selection to image (cut)' : 'convert selection to image',
        icon: '/assets/icons/context_menu/convert_to_image.png',
        register: true,
      },
      { layersChanged: params.deleteAfter, imagePoolChanged: true, selectionChanged: true }
    );
  }

  /**
   * Atomically render an ImagePool entry onto a layer using a custom top-down shader (or CPU fallback)
   * and optionally remove the entry from imagePool in ONE revision.
   */
  transferImagePoolPatchToLayer(params: {
    entryId: string;
    layerId: string;
    removeAfter: boolean;
    shaderKey: string;
    fragmentSrc: string;
    uniforms: Record<string, number | readonly [number, number]>;
    patchPixels: Uint8Array;
    patchSize: Size2D;
    fallbackCpuCompose?: (baseRgba: Uint8Array) => Uint8Array;
  }): boolean {
    const state = this.getState();
    const layerIdx = state.layers.findIndex((l) => l.id === params.layerId);
    if (layerIdx < 0) return false;
    const layer = state.layers[layerIdx];
    const engine = this.tileBacking.getEngine();

    let nextSurface: SparseTileSurface;
    if (engine && !engine.getGL().isContextLost()) {
      const res = engine.applyCustomEffectToSurfaceSync(layer.surface, state.canvasSize, {
        shaderKey: params.shaderKey,
        fragmentSrc: params.fragmentSrc,
        uniforms: params.uniforms,
        extraTextures: {
          u_patch: {
            pixels: params.patchPixels,
            width: params.patchSize.width,
            height: params.patchSize.height,
          },
        },
      });
      nextSurface = res.surface;
    } else if (params.fallbackCpuCompose) {
      const base = this.tileBacking.materializeRgbaSync(layer.surface, state.canvasSize);
      const composed = params.fallbackCpuCompose(new Uint8Array(base.buffer, base.byteOffset, base.byteLength));
      nextSurface = this.tileBacking.tileizeRgba(composed, state.canvasSize);
    } else {
      return false;
    }

    const nextLayers = state.layers.map((l, i) => (i === layerIdx ? { ...l, surface: nextSurface } : l));
    const nextPool = params.removeAfter ? state.imagePool.filter((e) => e.id !== params.entryId) : state.imagePool;
    if (params.removeAfter && this.uiState.selectedImageEntryId === params.entryId) {
      this.uiState.selectedImageEntryId = undefined;
    }

    this.commit(
      { ...state, layers: nextLayers, imagePool: nextPool },
      {
        label: 'transfer image to layer',
        icon: '/assets/icons/actions/image.png',
        register: true,
      },
      { layersChanged: true, imagePoolChanged: params.removeAfter }
    );
    return true;
  }

  // ============================================================================
  // Zero-Copy Named Snapshots (Git Tags over ProjectStateV3)
  // ============================================================================

  createSnapshot(options?: { name?: string; description?: string; thumbnailRgba?: Uint8Array; thumbnailSize?: Size2D }): NamedSnapshotV3 {
    const state = this.getState();
    const now = new Date();
    let thumbnail: NamedSnapshotV3['thumbnail'];
    if (options?.thumbnailRgba && options.thumbnailSize && options.thumbnailSize.width > 0 && options.thumbnailSize.height > 0) {
      const packed = gzipDeflate(options.thumbnailRgba);
      const blobId = this.tileBacking.registerBlob(packed, 'raw');
      thumbnail = {
        blobId,
        width: options.thumbnailSize.width,
        height: options.thumbnailSize.height,
      };
    }

    const snap: NamedSnapshotV3 = {
      id: `snap_${v4()}`,
      name: options?.name ?? `${now.toLocaleDateString()} ${now.toLocaleTimeString()}`,
      description: options?.description,
      createdAt: Date.now(),
      state,
      thumbnail,
    };

    this.snapshots = [...this.snapshots, snap];
    this.emit({ kind: 'snapshot', markDirty: true, snapshotsChanged: true });
    return snap;
  }

  addSnapshotRecord(snapshot: NamedSnapshotV3): void {
    this.snapshots = [...this.snapshots, snapshot];
    this.emit({ kind: 'snapshot', markDirty: true, snapshotsChanged: true });
  }

  overwriteSnapshotByName(name: string, snapshot: NamedSnapshotV3): void {
    const exists = this.snapshots.some((s) => s.name === name);
    this.snapshots = exists ? this.snapshots.map((s) => (s.name === name ? snapshot : s)) : [...this.snapshots, snapshot];
    this.collectGarbage();
    this.emit({ kind: 'snapshot', markDirty: true, snapshotsChanged: true });
  }

  deleteSnapshot(snapshotId: string): boolean {
    const before = this.snapshots.length;
    this.snapshots = this.snapshots.filter((s) => s.id !== snapshotId);
    if (this.snapshots.length === before) return false;
    this.collectGarbage();
    this.emit({ kind: 'snapshot', markDirty: true, snapshotsChanged: true });
    return true;
  }

  /**
   * Restore a NamedSnapshot as a new undoable revision on the timeline (zero disk I/O, works in Desktop & Browser!).
   */
  restoreSnapshot(snapshotId: string, options?: { backup?: boolean; backupThumb?: { rgba: Uint8Array; size: Size2D } }): boolean {
    const snap = this.snapshots.find((s) => s.id === snapshotId);
    if (!snap) return false;

    if (options?.backup) {
      const now = new Date();
      this.createSnapshot({
        name: `backup: ${now.toLocaleDateString()}-${now.toLocaleTimeString()}`,
        thumbnailRgba: options.backupThumb?.rgba,
        thumbnailSize: options.backupThumb?.size,
      });
    }

    this.commit(
      snap.state,
      {
        label: `restore snapshot / ${snap.name}`,
        icon: '/assets/icons/actions/layer.png',
        register: true,
      },
      { layersChanged: true, selectionChanged: true, imagePoolChanged: true, canvasSizeChanged: true }
    );
    return true;
  }

  getSnapshotThumbnailBytes(snapshot: NamedSnapshotV3): { packedBuffer: Uint8Array; width: number; height: number } | undefined {
    if (!snapshot.thumbnail) return undefined;
    const packedBuffer = this.tileBacking.getBlobBytes(snapshot.thumbnail.blobId);
    if (!packedBuffer) return undefined;
    return {
      packedBuffer,
      width: snapshot.thumbnail.width,
      height: snapshot.thumbnail.height,
    };
  }

  /** Decode a snapshot thumbnail directly into raw RGBA8 bytes (handles both gzip-packed and raw thumbnails). */
  getSnapshotThumbnailRgba(snapshot: NamedSnapshotV3): { rgba: Uint8ClampedArray; width: number; height: number } | undefined {
    const thumb = this.getSnapshotThumbnailBytes(snapshot);
    if (!thumb) return undefined;
    const expected = thumb.width * thumb.height * 4;
    try {
      const raw = thumb.packedBuffer.byteLength === expected ? thumb.packedBuffer : gzipInflate(thumb.packedBuffer);
      return {
        rgba: new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength),
        width: thumb.width,
        height: thumb.height,
      };
    } catch {
      return undefined;
    }
  }

  // ============================================================================
  // Pixel Readbacks & Stateless Thumbnails
  // ============================================================================

  exportLayerRgbaSync(layerId: string): Uint8ClampedArray {
    const state = this.getState();
    const layer = state.layers.find((l) => l.id === layerId);
    if (!layer) throw new Error(`ProjectSession.exportLayerRgbaSync: layer not found: ${layerId}`);
    return this.tileBacking.materializeRgbaSync(layer.surface, state.canvasSize);
  }

  async exportLayerRgbaAsync(layerId: string): Promise<Uint8ClampedArray> {
    const state = this.getState();
    const layer = state.layers.find((l) => l.id === layerId);
    if (!layer) throw new Error(`ProjectSession.exportLayerRgbaAsync: layer not found: ${layerId}`);
    return this.tileBacking.materializeRgbaAsync(layer.surface, state.canvasSize);
  }

  readPixelSync(layerId: string, x: number, y: number): RGBA | undefined {
    const state = this.getState();
    const layer = state.layers.find((l) => l.id === layerId);
    if (!layer) return undefined;
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= state.canvasSize.width || py >= state.canvasSize.height) return undefined;
    return this.tileBacking.readPixelSync(layer.surface, state.canvasSize, px, py);
  }

  composeSubsetRgbaSync(layersTopToBottom: readonly ProjectLayerV3[], baseColor: RGBA): Uint8ClampedArray {
    const state = this.getState();
    const engine = this.tileBacking.getEngine();
    if (engine && !engine.getGL().isContextLost()) {
      const scene: RenderScene = {
        canvasSize: state.canvasSize,
        baseColor,
        layers: layersTopToBottom.map((l) => ({
          id: l.id,
          visible: l.visible,
          opacity: l.opacity,
          blendMode: l.blendMode,
          surface: l.surface,
        })),
        stage: { kind: 'idle' },
      };
      const pinned = this.collectVisiblePinnedTileIds(layersTopToBottom);
      const raw = engine.renderSceneToRgbaSync(scene, pinned);
      return new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength);
    }

    const cpuLayers = layersTopToBottom.map((l) => {
      const rgba = this.tileBacking.materializeRgbaSync(l.surface, state.canvasSize);
      return {
        visible: l.visible,
        opacity: l.opacity,
        blendMode: l.blendMode,
        rgba: new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength),
      };
    });
    const out = composeLayersCpu(cpuLayers, state.canvasSize, baseColor);
    return new Uint8ClampedArray(out.buffer, out.byteOffset, out.byteLength);
  }

  renderCompositeRgbaSync(options?: { includeBaseLayer?: boolean }): Uint8ClampedArray {
    const state = this.getState();
    const baseColor = options?.includeBaseLayer === false ? ([0, 0, 0, 0] as RGBA) : baseLayerToRgba255(state.baseLayer);
    return this.composeSubsetRgbaSync(state.layers, baseColor);
  }

  renderLayerThumbnailSync(layerId: string, thumbSize: Size2D): ImageData | undefined {
    const state = this.getState();
    const layer = state.layers.find((l) => l.id === layerId);
    if (!layer || thumbSize.width <= 0 || thumbSize.height <= 0) return undefined;
    const w = Math.max(1, Math.round(thumbSize.width));
    const h = Math.max(1, Math.round(thumbSize.height));

    const engine = this.tileBacking.getEngine();
    let rgba: Uint8Array;
    if (engine && !engine.getGL().isContextLost()) {
      rgba = engine.renderSurfaceThumbnailSync(layer.surface, state.canvasSize, { width: w, height: h });
    } else {
      const full = this.tileBacking.materializeRgbaSync(layer.surface, state.canvasSize);
      rgba = renderThumbnailCpu(new Uint8Array(full.buffer, full.byteOffset, full.byteLength), state.canvasSize, { width: w, height: h });
    }
    const clamped = new Uint8ClampedArray(rgba.byteLength);
    clamped.set(rgba);
    return new ImageData(clamped, w, h);
  }

  renderCanvasThumbnailSync(thumbSize: Size2D, includeBaseLayer = true): ImageData | undefined {
    const state = this.getState();
    if (thumbSize.width <= 0 || thumbSize.height <= 0 || state.canvasSize.width <= 0 || state.canvasSize.height <= 0) {
      return undefined;
    }
    const w = Math.max(1, Math.round(thumbSize.width));
    const h = Math.max(1, Math.round(thumbSize.height));
    const full = this.renderCompositeRgbaSync({ includeBaseLayer });
    const thumb = renderThumbnailCpu(new Uint8Array(full.buffer, full.byteOffset, full.byteLength), state.canvasSize, { width: w, height: h });
    const clamped = new Uint8ClampedArray(thumb.byteLength);
    clamped.set(thumb);
    return new ImageData(clamped, w, h);
  }

  // ============================================================================
  // Reachability GC & Canonical .sledge V3 Export
  // ============================================================================

  collectReachableIds(): Set<string> {
    const data: ProjectV3Data = {
      metadata: this.metadata,
      timeline: this.timeline,
      cursor: this.cursor,
      snapshots: this.snapshots,
    };
    const ids = collectReachableChunkIds(data);
    if (this.stage.kind === 'stroke' && this.stage.selectionMask) {
      for (const tid of this.stage.selectionMask.tiles.values()) ids.add(tid);
    } else if (this.stage.kind === 'floatingMove') {
      for (const tid of this.stage.liftedMask.tiles.values()) ids.add(tid);
    } else if (this.stage.kind === 'effectPreview') {
      for (const tid of this.stage.previewSurface.tiles.values()) ids.add(tid);
    }
    for (const pinned of this.activeExportPinSets) {
      for (const id of pinned) ids.add(id);
    }
    return ids;
  }

  collectGarbage(): number {
    return this.tileBacking.collectGarbage(this.collectReachableIds());
  }

  /**
   * Export the entire session (current state, full timeline, named snapshots, imagePool blobs)
   * into a canonical content-addressed .sledge V3 binary container.
   */
  async exportV3Bytes(options: {
    sledgeVersion: string;
    includeSnapshots?: boolean;
    signal?: AbortSignal;
    onProgress?: (phase: SaveAssemblyPhase, done: number, total: number) => void;
  }): Promise<Uint8Array> {
    const { sledgeVersion, signal, onProgress } = options;
    const includeSnapshots = options.includeSnapshots !== false;

    signal?.throwIfAborted();
    await this.tileBacking.waitAllWarm();
    signal?.throwIfAborted();

    // Capture a point-in-time immutable view of timeline, cursor, snapshots, and UI metadata
    // BEFORE any async chunk export yields, so concurrent undo/redo/edits cannot skew the saved file.
    const timelineSnapshot = [...this.timeline];
    const cursorSnapshot = this.cursor;
    const currentState = timelineSnapshot[cursorSnapshot]?.state ?? this.getState();
    const snapshotsToSave = includeSnapshots ? [...this.snapshots] : [];
    const metadataSnapshot = {
      sledgeVersion,
      lastSavedAt: Date.now(),
      autoSnapshotEnabled: this.uiState.projectInfo.autoSnapshotEnabled,
      autoSnapshotInterval: this.uiState.projectInfo.autoSnapshotInterval,
      activeLayerId: this.uiState.activeLayerId,
      selectedLayerIds: Array.from(this.uiState.selectedLayerIds),
      imagePoolPreserveAspectRatio: this.uiState.preserveAspectRatio,
    };

    // 1. Collect reachable chunk IDs grouped so progress accurately reflects active layers vs history vs snapshots
    const currentLayerIds = new Set<string>();
    collectReachableChunkIdsFromState(currentState, currentLayerIds);

    const historyExtraIds = new Set<string>();
    for (const rev of timelineSnapshot) {
      collectReachableChunkIdsFromState(rev.state, historyExtraIds);
    }
    for (const id of currentLayerIds) historyExtraIds.delete(id);

    const snapshotExtraIds = new Set<string>();
    for (const snap of snapshotsToSave) {
      collectReachableChunkIdsFromState(snap.state, snapshotExtraIds);
      if (snap.thumbnail) snapshotExtraIds.add(snap.thumbnail.blobId);
    }
    for (const id of currentLayerIds) snapshotExtraIds.delete(id);
    for (const id of historyExtraIds) snapshotExtraIds.delete(id);

    const exportPinSet = new Set<string>([...currentLayerIds, ...historyExtraIds, ...snapshotExtraIds]);
    this.activeExportPinSets.add(exportPinSet);

    try {
      const idRemap = new Map<string, string>();
      const chunks = new Map<string, V3ChunkPayload>();

      const exportGroup = async (phase: 'layers' | 'history' | 'snapshots', ids: Set<string>) => {
        const list = Array.from(ids);
        onProgress?.(phase, 0, list.length);
        for (let i = 0; i < list.length; i++) {
          signal?.throwIfAborted();
          const rawId = list[i];
          const exported = await this.tileBacking.exportChunkAsync(rawId);
          idRemap.set(rawId, exported.chunkId);
          if (!chunks.has(exported.chunkId)) {
            chunks.set(exported.chunkId, exported.payload);
          }
          onProgress?.(phase, i + 1, list.length);
        }
      };

      await exportGroup('layers', currentLayerIds);
      await exportGroup('history', historyExtraIds);
      await exportGroup('snapshots', snapshotExtraIds);

      signal?.throwIfAborted();
      onProgress?.('pack', 0, 1);

      const remapSurface = (surface: SparseTileSurface): SparseTileSurface => {
        const next = new Map<TileKey, TileId>();
        for (const [k, v] of surface.tiles.entries()) {
          next.set(k, idRemap.get(v) ?? v);
        }
        return { tileSize: TILE_SIZE, format: surface.format, tiles: next };
      };

      const remapState = (st: ProjectStateV3): ProjectStateV3 => ({
        canvasSize: { ...st.canvasSize },
        baseLayer: { ...st.baseLayer },
        layers: st.layers.map((l) => ({ ...l, surface: remapSurface(l.surface) })),
        selection: st.selection ? remapSurface(st.selection) : null,
        imagePool: st.imagePool.map((item) => ({
          ...item,
          blobId: idRemap.get(item.blobId) ?? item.blobId,
          base: { ...item.base },
          transform: { ...item.transform },
        })),
      });

      const canonicalData: ProjectV3Data = {
        metadata: metadataSnapshot,
        timeline: timelineSnapshot.map((rev) => ({
          ...rev,
          state: remapState(rev.state),
        })),
        cursor: cursorSnapshot,
        snapshots: snapshotsToSave.map((snap) => ({
          ...snap,
          state: remapState(snap.state),
          thumbnail: snap.thumbnail
            ? {
                ...snap.thumbnail,
                blobId: idRemap.get(snap.thumbnail.blobId) ?? snap.thumbnail.blobId,
              }
            : undefined,
        })),
      };

      const packed = packProjectV3(canonicalData, chunks);
      onProgress?.('pack', 1, 1);
      return packed.bytes;
    } finally {
      this.activeExportPinSets.delete(exportPinSet);
    }
  }
}

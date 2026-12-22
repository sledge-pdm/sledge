export const PERF_LOG_SCHEMA_VERSION = 1 as const;

export type PerfTrigger = 'record' | 'dump';

export type PerfOpCategory = 'draw' | 'selection' | 'effect' | 'layer' | 'canvas' | 'history' | 'io' | 'viewport' | 'other';

export type PerfOpMode = 'continuous' | 'oneshot';

export type PerfOpStatus = 'completed' | 'cancelled' | 'failed';

export type PerfParamValue = number | string | boolean | null;

export interface PerfQuantileStats {
  count: number;
  min: number;
  avg: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

export interface PerfPhaseStats {
  count: number;
  sumMs: number;
  maxMs: number;
  p95Ms: number;
}

export interface ProcessMemoryInfo {
  total_bytes: number;
  main_bytes: number;
  children_bytes: number;
}

export interface PerfMemorySnapshot {
  tMs: number;
  jsHeapUsedBytes: number | null;
  jsHeapTotalBytes: number | null;
  processTotalRssBytes: number | null;
  processMainRssBytes: number | null;
  processChildrenRssBytes: number | null;
  engineCpuTiles: number;
  engineCpuRawBytes: number;
  engineCpuDeflatedBytes: number;
  engineGpuHotRgbaTiles: number;
  engineGpuHotR8Tiles: number;
  engineGpuAtlasPages: number;
  engineGpuEstimatedBytes: number;
}

export interface PerfSessionMeta {
  app: {
    version: string;
    mode: 'dev' | 'prod';
    enginePackage: string;
  };
  runtime: {
    userAgent: string;
    platform: string;
    hardwareConcurrency: number;
    deviceMemoryGb: number | null;
    devicePixelRatio: number;
  };
  webgl: {
    vendor: string | null;
    renderer: string | null;
    version: string | null;
    maxTextureSize: number;
    maxArrayTextureLayers: number;
    gpuTimerSupported: boolean;
    gpuCacheMode: string;
  };
  config: {
    targetFPS: number;
    canvasRenderingMode: string;
    useRawMove: boolean;
  };
  document: {
    canvasWidth: number;
    canvasHeight: number;
    layerCount: number;
    visibleLayerCount: number;
    selectionActive: boolean;
  };
  capture: {
    uiFrozenDuringRecord: boolean;
    frameCapacity: number;
    frameDroppedCount: number;
  };
}

export interface PerfOpContext {
  canvasW: number;
  canvasH: number;
  visibleLayers: number;
  zoom: number;
}

export interface PerfOpCounters {
  drawCalls: number;
  tilesEvaluated: number;
  tilesRecomposed: number;
  tilesCacheHit: number;
  gpuUploads: number;
  gpuEvictions: number;
  overlayUploads: number;
  cpuTilesDelta: number;
}

export interface PerfOpFrameSummary {
  frameCount: number;
  renderedFrameCount: number;
  dtMs: PerfQuantileStats | null;
  inputToFrameMs: PerfQuantileStats | null;
  composeCpuMs: PerfQuantileStats | null;
  gpuMs: PerfQuantileStats | null;
  gpuSampleCount: number;
  dropped16ms: number;
  dropped33ms: number;
  longTaskCount: number;
  longTaskMaxMs: number;
}

export interface PerfOpRecord {
  opId: number;
  kind: string;
  category: PerfOpCategory;
  mode: PerfOpMode;
  status: PerfOpStatus;
  t0Ms: number;
  durMs: number;
  context: PerfOpContext;
  params: Record<string, PerfParamValue>;
  phases: Record<string, PerfPhaseStats>;
  counters: PerfOpCounters;
  frameSummary: PerfOpFrameSummary;
}

export interface PerfFramesSoA {
  count: number;
  t: number[];
  dt: number[];
  opId: number[];
  rendered: number[];
  inputCount: number[];
  inputToFrameMs: (number | null)[];
  stampMsSum: number[];
  stampMsMax: number[];
  composeMs: number[];
  gpuMs: (number | null)[];
  drawCalls: number[];
  tilesRecomposed: number[];
  tilesCacheHit: number[];
  gpuUploads: number[];
  overlayUploads: number[];
  jsHeapMb: (number | null)[];
}

export interface PerfLongTaskRecord {
  tMs: number;
  durMs: number;
  opId: number;
}

export interface PerfLogDocument {
  schemaVersion: typeof PERF_LOG_SCHEMA_VERSION;
  sessionId: string;
  label?: string;
  trigger: PerfTrigger;
  startedAtIso: string;
  endedAtIso: string;
  durationMs: number;
  meta: PerfSessionMeta;
  memorySnapshots: {
    start: PerfMemorySnapshot;
    end: PerfMemorySnapshot;
  };
  ops: PerfOpRecord[];
  frames: PerfFramesSoA;
  longTasks: PerfLongTaskRecord[];
}

export interface BeginOpInput {
  kind: string;
  category: PerfOpCategory;
  mode: PerfOpMode;
  params?: Record<string, PerfParamValue>;
}

export interface PerfOpHandle {
  readonly opId: number;
  addPhase(name: string, durMs: number): void;
  setParam(key: string, value: PerfParamValue): void;
  setParams(params: Record<string, PerfParamValue>): void;
  end(status?: PerfOpStatus): PerfOpRecord | null;
}

export interface PerfLiveSnapshot {
  isEnabled: boolean;
  isRecording: boolean;
  recordElapsedMs: number;
  recordFrameCount: number;
  recordOpCount: number;
  gpuTimerSupported: boolean;
  fps: number;
  frameDtAvgMs: number;
  frameDtP95Ms: number;
  frameDropped16ms: number;
  lastComposeMs: number;
  lastGpuMs: number | null;
  lastDrawCalls: number;
  lastTilesEvaluated: number;
  lastTilesRecomposed: number;
  lastTilesCacheHit: number;
  lastOverlayUploads: number;
  jsHeapUsedBytes: number | null;
  jsHeapTotalBytes: number | null;
  engineCpuTiles: number;
  engineCpuRawBytes: number;
  engineCpuDeflatedBytes: number;
  engineGpuHotRgbaTiles: number;
  engineGpuHotR8Tiles: number;
  engineGpuAtlasPages: number;
  engineGpuEstimatedBytes: number;
  engineGpuTotalUploads: number;
  engineGpuTotalEvictions: number;
  recentOps: PerfOpRecord[];
}

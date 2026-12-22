import type { ComposeStats, TileStoreStats } from '@sledge-pdm/engine';
import type { GpuTileCacheStats } from '@sledge-pdm/engine/webgl';
import { FrameRingBuffer } from './FrameRingBuffer';
import { GpuTimer } from './GpuTimer';
import { computePhaseStats, createShortSessionId, round2 } from './stats';
import {
  PERF_LOG_SCHEMA_VERSION,
  type BeginOpInput,
  type PerfLiveSnapshot,
  type PerfLogDocument,
  type PerfLongTaskRecord,
  type PerfMemorySnapshot,
  type PerfOpContext,
  type PerfOpCounters,
  type PerfOpHandle,
  type PerfOpRecord,
  type PerfOpStatus,
  type PerfParamValue,
  type PerfSessionMeta,
  type ProcessMemoryInfo,
} from './types';

const STANDBY_FRAME_CAPACITY = 3600;
const RECORD_FRAME_CAPACITY = 36000;
const MAX_STANDBY_OPS = 64;
const MAX_LONGTASKS = 2000;
const HEAP_SAMPLE_INTERVAL_MS = 250;
const RECENT_OP_ATTRIBUTION_WINDOW_MS = 500;
const TILE_RGBA_BYTES = 256 * 256 * 4;
const TILE_R8_BYTES = 256 * 256;

export interface PerfRuntimeProvider {
  getAppVersion(): Promise<string>;
  getProcessMemory(): Promise<ProcessMemoryInfo | null>;
  getGLContext(): WebGL2RenderingContext | null;
  getGpuCacheStats(): GpuTileCacheStats | null;
  getGpuCacheMode(): string;
  getTileStoreStats(): TileStoreStats | null;
  getDocumentContext(): {
    canvasW: number;
    canvasH: number;
    layerCount: number;
    visibleLayers: number;
    selectionActive: boolean;
    zoom: number;
  };
  getConfigSnapshot(): {
    targetFPS: number;
    canvasRenderingMode: string;
    useRawMove: boolean;
  };
  getRuntimePlatform(): string;
}

interface InternalOpState {
  opId: number;
  kind: string;
  category: BeginOpInput['category'];
  mode: BeginOpInput['mode'];
  status: PerfOpStatus;
  t0AbsMs: number;
  t1AbsMs: number;
  context: PerfOpContext;
  params: Record<string, PerfParamValue>;
  phaseSamples: Map<string, number[]>;
  counters: PerfOpCounters;
  startCpuTiles: number;
  ended: boolean;
}

const DEFAULT_PROVIDER: PerfRuntimeProvider = {
  getAppVersion: async () => '0.0.0',
  getProcessMemory: async () => null,
  getGLContext: () => null,
  getGpuCacheStats: () => null,
  getGpuCacheMode: () => 'unknown',
  getTileStoreStats: () => null,
  getDocumentContext: () => ({
    canvasW: 0,
    canvasH: 0,
    layerCount: 0,
    visibleLayers: 0,
    selectionActive: false,
    zoom: 1,
  }),
  getConfigSnapshot: () => ({
    targetFPS: 60,
    canvasRenderingMode: 'adaptive',
    useRawMove: false,
  }),
  getRuntimePlatform: () => 'unknown',
};

export class PerfCollector {
  private provider: PerfRuntimeProvider = DEFAULT_PROVIDER;
  private enabled = false;
  private recording = false;
  private stoppingRecording = false;
  private recordGeneration = 0;

  private standbyFrames = new FrameRingBuffer(STANDBY_FRAME_CAPACITY);
  private recordFrames: FrameRingBuffer | null = null;
  private gpuTimer = new GpuTimer();

  private standbyOriginAbsMs = nowMs();
  private standbyStartedIso = new Date().toISOString();
  private standbyStartMemory: PerfMemorySnapshot | null = null;

  private recordSessionId = '';
  private recordLabel: string | undefined;
  private recordOriginAbsMs = 0;
  private recordStartedIso = '';
  private recordStartMemory: PerfMemorySnapshot | null = null;
  private recordStartMemoryPromise: Promise<PerfMemorySnapshot> | null = null;

  private nextOpId = 1;
  private activeOps: InternalOpState[] = [];
  private standbyOps: InternalOpState[] = [];
  private lastRecordedOps: PerfOpRecord[] = [];
  private recordOps: InternalOpState[] = [];
  private lastCompletedOp: InternalOpState | null = null;

  private standbyLongTasks: PerfLongTaskRecord[] = [];
  private recordLongTasks: PerfLongTaskRecord[] = [];
  private longTaskObserver: PerformanceObserver | null = null;

  private lastFrameAbsMs = 0;
  private pendingInputCount = 0;
  private pendingFirstInputTs = Number.NaN;
  private pendingStampSumMs = 0;
  private pendingStampMaxMs = 0;

  private lastHeapSampleAbsMs = -Infinity;
  private cachedHeapUsedBytes: number | null = null;
  private cachedHeapTotalBytes: number | null = null;

  private prevGpuTotalUploads = 0;
  private prevGpuTotalEvictions = 0;

  private lastComposeMs = 0;
  private lastComposeStats: ComposeStats = {
    drawCalls: 0,
    tilesEvaluated: 0,
    tilesRecomposed: 0,
    tilesCacheHit: 0,
    overlayUploads: 0,
  };

  private lastExportedDocument: PerfLogDocument | null = null;

  setProvider(provider: PerfRuntimeProvider): void {
    this.provider = provider;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) {
      this.standbyOriginAbsMs = nowMs();
      this.standbyStartedIso = new Date().toISOString();
      this.standbyFrames.clear();
      this.standbyOps = [];
      this.lastRecordedOps = [];
      this.standbyLongTasks = [];
      this.lastFrameAbsMs = 0;
      this.syncGpuCounterBaseline();
      this.attachLongTaskObserver();
      this.standbyStartMemory = this.buildMemorySnapshotSync(0, null);
    } else {
      if (this.recording || this.stoppingRecording) {
        this.cancelRecording();
      }
      this.detachLongTaskObserver();
      this.gpuTimer.dispose();
      this.activeOps = [];
      this.lastRecordedOps = [];
      this.lastCompletedOp = null;
      this.resetPendingInput();
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  isCollecting(): boolean {
    return this.enabled || this.recording;
  }

  isRecording(): boolean {
    return this.recording;
  }

  getLastDocument(): PerfLogDocument | null {
    return this.lastExportedDocument;
  }

  setLastDocument(doc: PerfLogDocument | null): void {
    this.lastExportedDocument = doc;
  }

  attachWebGL(gl: WebGL2RenderingContext | null): void {
    if (!this.isCollecting()) {
      if (!gl) this.gpuTimer.dispose();
      return;
    }
    this.gpuTimer.attach(gl);
  }

  isGpuTimerSupported(): boolean {
    if (!this.gpuTimer.isSupported()) {
      const gl = this.provider.getGLContext();
      if (gl) this.gpuTimer.attach(gl);
    }
    return this.gpuTimer.isSupported();
  }

  recordPointerInput(eventTimestampMs?: number): void {
    if (!this.isCollecting()) return;
    this.pendingInputCount++;
    if (!Number.isFinite(this.pendingFirstInputTs)) {
      const ts = typeof eventTimestampMs === 'number' && Number.isFinite(eventTimestampMs) && eventTimestampMs > 0 ? eventTimestampMs : nowMs();
      this.pendingFirstInputTs = ts;
    }
  }

  recordStampTiming(durMs: number): void {
    if (!this.isCollecting()) return;
    this.pendingStampSumMs += durMs;
    if (durMs > this.pendingStampMaxMs) {
      this.pendingStampMaxMs = durMs;
    }
  }

  beginOp(input: BeginOpInput): PerfOpHandle | null {
    if (!this.isCollecting()) return null;

    const doc = this.provider.getDocumentContext();
    const tileStats = this.provider.getTileStoreStats();

    const state: InternalOpState = {
      opId: this.nextOpId++,
      kind: input.kind,
      category: input.category,
      mode: input.mode,
      status: 'completed',
      t0AbsMs: nowMs(),
      t1AbsMs: 0,
      context: {
        canvasW: doc.canvasW,
        canvasH: doc.canvasH,
        visibleLayers: doc.visibleLayers,
        zoom: round2(doc.zoom),
      },
      params: input.params ? { ...input.params } : {},
      phaseSamples: new Map(),
      counters: {
        drawCalls: 0,
        tilesEvaluated: 0,
        tilesRecomposed: 0,
        tilesCacheHit: 0,
        gpuUploads: 0,
        gpuEvictions: 0,
        overlayUploads: 0,
        cpuTilesDelta: 0,
      },
      startCpuTiles: tileStats?.tileCount ?? 0,
      ended: false,
    };

    this.activeOps.push(state);
    this.pushOpToStore(state);

    return {
      opId: state.opId,
      addPhase: (name: string, durMs: number) => {
        this.addPhaseToState(state, name, durMs);
      },
      setParam: (key: string, value: PerfParamValue) => {
        state.params[key] = value;
      },
      setParams: (params: Record<string, PerfParamValue>) => {
        for (const [k, v] of Object.entries(params)) {
          state.params[k] = v;
        }
      },
      end: (status: PerfOpStatus = 'completed') => this.endOpInternal(state, status),
    };
  }

  measureOpSync<T>(input: BeginOpInput, fn: (op: PerfOpHandle | null) => T): T {
    const op = this.beginOp(input);
    if (!op) return fn(null);
    try {
      const result = fn(op);
      op.end('completed');
      return result;
    } catch (error) {
      op.end('failed');
      throw error;
    }
  }

  async measureOpAsync<T>(input: BeginOpInput, fn: (op: PerfOpHandle | null) => Promise<T>): Promise<T> {
    const op = this.beginOp(input);
    if (!op) return await fn(null);
    try {
      const result = await fn(op);
      op.end('completed');
      return result;
    } catch (error) {
      op.end('failed');
      throw error;
    }
  }

  recordPhaseOnActiveOp(phaseName: string, durMs: number, activeOnly = false): void {
    if (!this.isCollecting()) return;
    const target = activeOnly ? this.getActiveOp() : this.getAttributionOp(nowMs());
    if (!target) return;
    this.addPhaseToState(target, phaseName, durMs);
  }

  beginRenderFrameGpuQuery(): boolean {
    if (!this.recording || !this.recordFrames) return false;
    if (!this.gpuTimer.isSupported()) {
      const gl = this.provider.getGLContext();
      if (gl) this.gpuTimer.attach(gl);
    }
    if (!this.gpuTimer.isSupported()) return false;
    const nextSeq = this.recordFrames.getTotalWritten();
    return this.gpuTimer.beginFrame(nextSeq);
  }

  endRenderFrameGpuQuery(): void {
    this.gpuTimer.endFrame();
  }

  abortRenderFrameGpuQuery(): void {
    this.gpuTimer.abortFrame();
  }

  pollGpuTimer(): void {
    if (!this.recording || !this.recordFrames) return;
    const targetFrames = this.recordFrames;
    this.gpuTimer.poll((frameSeq, gpuMs) => {
      targetFrames.setGpuMs(frameSeq, gpuMs);
    });
  }

  onRenderFrame(args: { rendered: boolean; composeMs?: number; stats?: ComposeStats }): void {
    if (!this.isCollecting()) return;

    const frameAbsMs = nowMs();
    const dtMs = this.lastFrameAbsMs > 0 ? Math.max(0, frameAbsMs - this.lastFrameAbsMs) : 0;
    this.lastFrameAbsMs = frameAbsMs;

    this.sampleJsHeapIfNeeded(frameAbsMs);

    const activeBuffer = this.recording && this.recordFrames ? this.recordFrames : this.standbyFrames;
    const originAbsMs = this.recording ? this.recordOriginAbsMs : this.standbyOriginAbsMs;
    const relTMs = Math.max(0, frameAbsMs - originAbsMs);

    const { uploadsDelta: gpuUploadsDelta, evictionsDelta: gpuEvictionsDelta } = this.consumeGpuCounterDelta();

    const activeOp = this.getActiveOp();
    const activeContinuousOp = this.getActiveContinuousOp();
    const hasTrailingWork = args.rendered || gpuUploadsDelta > 0 || gpuEvictionsDelta > 0;
    const trailingOp = !activeOp && hasTrailingWork ? this.getTrailingCompletedOp(frameAbsMs) : null;
    const attrOp = activeOp ?? trailingOp;
    const frameOpId = activeContinuousOp?.opId ?? attrOp?.opId ?? 0;

    const composeMs = args.rendered ? (args.composeMs ?? 0) : 0;
    const drawCalls = args.rendered ? (args.stats?.drawCalls ?? 0) : 0;
    const tilesEvaluated = args.rendered ? (args.stats?.tilesEvaluated ?? 0) : 0;
    const tilesRecomposed = args.rendered ? (args.stats?.tilesRecomposed ?? 0) : 0;
    const tilesCacheHit = args.rendered ? (args.stats?.tilesCacheHit ?? 0) : 0;
    const overlayUploads = args.rendered ? (args.stats?.overlayUploads ?? 0) : 0;

    let inputToFrameMs = Number.NaN;
    if (args.rendered && Number.isFinite(this.pendingFirstInputTs)) {
      const lag = frameAbsMs - this.pendingFirstInputTs;
      if (lag >= 0 && lag < 10_000) {
        inputToFrameMs = lag;
      }
    }

    const jsHeapMb = this.cachedHeapUsedBytes !== null ? this.cachedHeapUsedBytes / (1024 * 1024) : Number.NaN;

    activeBuffer.push({
      tMs: relTMs,
      dtMs,
      opId: frameOpId,
      rendered: args.rendered,
      inputCount: this.pendingInputCount,
      inputToFrameMs,
      stampMsSum: this.pendingStampSumMs,
      stampMsMax: this.pendingStampMaxMs,
      composeMs,
      drawCalls,
      tilesRecomposed,
      tilesCacheHit,
      gpuUploads: gpuUploadsDelta,
      overlayUploads,
      jsHeapMb,
    });

    if (args.rendered) {
      this.lastComposeMs = composeMs;
      if (args.stats) {
        this.lastComposeStats = args.stats;
      }
      if (attrOp) {
        this.addPhaseToState(attrOp, 'compose', composeMs);
        attrOp.counters.drawCalls += drawCalls;
        attrOp.counters.tilesEvaluated += tilesEvaluated;
        attrOp.counters.tilesRecomposed += tilesRecomposed;
        attrOp.counters.tilesCacheHit += tilesCacheHit;
        attrOp.counters.overlayUploads += overlayUploads;
      }
    }

    if (attrOp && (gpuUploadsDelta > 0 || gpuEvictionsDelta > 0)) {
      attrOp.counters.gpuUploads += gpuUploadsDelta;
      attrOp.counters.gpuEvictions += gpuEvictionsDelta;
    }

    if (args.rendered || this.pendingInputCount > 0) {
      this.resetPendingInput();
    }
  }

  startRecording(label?: string): void {
    if (this.recording || this.stoppingRecording) return;

    this.recordGeneration++;
    this.recording = true;
    this.recordSessionId = createShortSessionId();
    this.recordLabel = label?.trim() ? label.trim() : undefined;
    this.recordOriginAbsMs = nowMs();
    this.recordStartedIso = new Date().toISOString();
    this.recordFrames = new FrameRingBuffer(RECORD_FRAME_CAPACITY);
    this.recordOps = [];
    this.recordLongTasks = [];
    this.activeOps = [];
    this.lastCompletedOp = null;
    this.lastFrameAbsMs = 0;
    this.resetPendingInput();
    this.syncGpuCounterBaseline();
    this.attachLongTaskObserver();

    const gl = this.provider.getGLContext();
    if (gl) {
      this.gpuTimer.attach(gl);
      this.gpuTimer.discardPending();
    }

    this.recordStartMemory = this.buildMemorySnapshotSync(0, null);
    this.recordStartMemoryPromise = this.captureMemorySnapshotAsync(0).then((snap) => {
      this.recordStartMemory = snap;
      return snap;
    });
  }

  cancelRecording(): void {
    if (!this.recording && !this.stoppingRecording) return;
    this.recordGeneration++;
    this.recording = false;
    this.gpuTimer.discardPending();
    this.recordFrames = null;
    this.recordOps = [];
    this.recordLongTasks = [];
    this.recordStartMemory = null;
    this.recordStartMemoryPromise = null;
    this.lastCompletedOp = null;
    if (!this.enabled) {
      this.detachLongTaskObserver();
    }
  }

  async stopRecording(): Promise<PerfLogDocument | null> {
    if (!this.recording || !this.recordFrames || this.stoppingRecording) return null;

    this.stoppingRecording = true;
    const stopGen = this.recordGeneration;

    // Poll any completed GPU queries before freezing the session
    this.pollGpuTimer();
    const endedAbsMs = nowMs();
    const endedAtIso = new Date().toISOString();
    const durationMs = Math.max(0, endedAbsMs - this.recordOriginAbsMs);

    // Close any ops still open at stop time before detaching recording buffers
    for (const op of [...this.activeOps]) {
      this.endOpInternal(op, 'cancelled');
    }

    const framesBuf = this.recordFrames;
    const opsSnapshot = [...this.recordOps];
    const longTasksSnapshot = [...this.recordLongTasks];
    const originAbsMs = this.recordOriginAbsMs;
    const startedAtIso = this.recordStartedIso;
    const sessionId = this.recordSessionId;
    const label = this.recordLabel;
    const startMemPromise = this.recordStartMemoryPromise;
    const fallbackStartMem = this.recordStartMemory ?? this.buildMemorySnapshotSync(0, null);

    // Detach live recording state synchronously before awaiting RAF/async IPC so concurrent
    // frames, cancelRecording(), or duplicate stopRecording() calls cannot mutate or crash framesBuf
    this.recording = false;
    this.recordFrames = null;
    this.recordOps = [];
    this.recordLongTasks = [];
    this.recordStartMemory = null;
    this.recordStartMemoryPromise = null;
    this.lastCompletedOp = null;
    this.syncGpuCounterBaseline();

    try {
      // One brief frame yield to allow the last in-flight GPU queries to become available without gl.finish()
      if (this.gpuTimer.isSupported() && typeof requestAnimationFrame === 'function') {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        if (this.recordGeneration === stopGen) {
          this.gpuTimer.poll((frameSeq, gpuMs) => {
            framesBuf.setGpuMs(frameSeq, gpuMs);
          });
        }
      }
      this.gpuTimer.discardPending();

      if (this.recordGeneration !== stopGen) {
        return null;
      }

      const [startMemory, endMemory, meta] = await Promise.all([
        startMemPromise ? startMemPromise.catch(() => fallbackStartMem) : Promise.resolve(fallbackStartMem),
        this.captureMemorySnapshotAsync(durationMs),
        this.buildSessionMeta(framesBuf.capacity, framesBuf.getDroppedCount(), true),
      ]);

      if (this.recordGeneration !== stopGen) {
        return null;
      }

      const finalizedOps = opsSnapshot.map((op) => this.materializeOpRecord(op, originAbsMs, framesBuf, longTasksSnapshot));

      // Keep finalized recorded ops separately for Recent Ops UI without polluting standbyOps / dumpRecent()
      this.lastRecordedOps = finalizedOps.slice(-MAX_STANDBY_OPS);

      const doc: PerfLogDocument = {
        schemaVersion: PERF_LOG_SCHEMA_VERSION,
        sessionId,
        label,
        trigger: 'record',
        startedAtIso,
        endedAtIso,
        durationMs: round2(durationMs),
        meta,
        memorySnapshots: {
          start: startMemory,
          end: endMemory,
        },
        ops: finalizedOps,
        frames: framesBuf.exportSoA(),
        longTasks: longTasksSnapshot.map((lt) => ({
          tMs: round2(lt.tMs),
          durMs: round2(lt.durMs),
          opId: lt.opId,
        })),
      };

      this.lastExportedDocument = doc;
      return doc;
    } finally {
      this.stoppingRecording = false;
      if (!this.enabled && !this.recording) {
        this.detachLongTaskObserver();
      }
    }
  }

  async dumpRecent(windowSeconds = 30, label?: string): Promise<PerfLogDocument | null> {
    const endedAbsMs = nowMs();
    const endedAtIso = new Date().toISOString();
    const windowMs = Math.max(1000, windowSeconds * 1000);
    const windowStartAbsMs = Math.max(this.standbyOriginAbsMs, endedAbsMs - windowMs);
    const minRelTMs = Math.max(0, windowStartAbsMs - this.standbyOriginAbsMs);
    const durationMs = Math.max(0, endedAbsMs - windowStartAbsMs);
    const startedAtIso = new Date(Date.now() - durationMs).toISOString();

    const [endMemory, meta] = await Promise.all([
      this.captureMemorySnapshotAsync(durationMs),
      this.buildSessionMeta(this.standbyFrames.capacity, this.standbyFrames.getDroppedCount(), false),
    ]);

    const startMemory = this.standbyStartMemory ?? this.buildMemorySnapshotSync(0, null);
    const filteredLongTasks = this.standbyLongTasks
      .filter((lt) => lt.tMs >= minRelTMs)
      .map((lt) => ({
        tMs: round2(lt.tMs - minRelTMs),
        durMs: round2(lt.durMs),
        opId: lt.opId,
      }));

    const filteredOps = this.standbyOps
      .filter((op) => op.ended && op.t1AbsMs >= windowStartAbsMs)
      .map((op) => {
        const record = this.materializeOpRecord(op, this.standbyOriginAbsMs, this.standbyFrames, this.standbyLongTasks);
        return {
          ...record,
          t0Ms: round2(Math.max(0, record.t0Ms - minRelTMs)),
        };
      });

    const doc: PerfLogDocument = {
      schemaVersion: PERF_LOG_SCHEMA_VERSION,
      sessionId: createShortSessionId(),
      label: label?.trim() ? label.trim() : undefined,
      trigger: 'dump',
      startedAtIso,
      endedAtIso,
      durationMs: round2(durationMs),
      meta,
      memorySnapshots: {
        start: startMemory,
        end: endMemory,
      },
      ops: filteredOps,
      frames: this.standbyFrames.exportSoA(minRelTMs, minRelTMs),
      longTasks: filteredLongTasks,
    };

    this.lastExportedDocument = doc;
    return doc;
  }

  getLiveSnapshot(recentOpsLimit = 15): PerfLiveSnapshot {
    const now = nowMs();
    this.sampleJsHeapIfNeeded(now);

    const activeFrames = this.recording && this.recordFrames ? this.recordFrames : this.standbyFrames;
    const dtStats = activeFrames.getRecentDtStats(1000);
    const tileStats = this.provider.getTileStoreStats();
    const gpuStats = this.provider.getGpuCacheStats();

    const recentOps: PerfOpRecord[] = [];
    if (!this.recording && recentOpsLimit > 0) {
      const merged: PerfOpRecord[] = [...this.lastRecordedOps];
      const endedStandby = this.standbyOps.filter((o) => o.ended).slice(-recentOpsLimit);
      for (const op of endedStandby) {
        merged.push(this.materializeOpRecord(op, this.standbyOriginAbsMs, this.standbyFrames, this.standbyLongTasks));
      }
      merged.sort((a, b) => b.opId - a.opId);
      for (let i = 0; i < merged.length && recentOps.length < recentOpsLimit; i++) {
        recentOps.push(merged[i]);
      }
    }

    return {
      isEnabled: this.enabled,
      isRecording: this.recording,
      recordElapsedMs: this.recording ? Math.max(0, now - this.recordOriginAbsMs) : 0,
      recordFrameCount: this.recording && this.recordFrames ? this.recordFrames.getCount() : 0,
      recordOpCount: this.recording ? this.recordOps.length : 0,
      gpuTimerSupported: this.isGpuTimerSupported(),
      fps: dtStats.fps,
      frameDtAvgMs: dtStats.avgMs,
      frameDtP95Ms: dtStats.p95Ms,
      frameDropped16ms: dtStats.dropped16ms,
      lastComposeMs: round2(this.lastComposeMs),
      lastGpuMs: activeFrames.getLatestGpuMs(),
      lastDrawCalls: this.lastComposeStats.drawCalls,
      lastTilesEvaluated: this.lastComposeStats.tilesEvaluated,
      lastTilesRecomposed: this.lastComposeStats.tilesRecomposed,
      lastTilesCacheHit: this.lastComposeStats.tilesCacheHit,
      lastOverlayUploads: this.lastComposeStats.overlayUploads,
      jsHeapUsedBytes: this.cachedHeapUsedBytes,
      jsHeapTotalBytes: this.cachedHeapTotalBytes,
      engineCpuTiles: tileStats?.tileCount ?? 0,
      engineCpuRawBytes: tileStats?.rawBytes ?? 0,
      engineCpuDeflatedBytes: tileStats?.deflatedBytes ?? 0,
      engineGpuHotRgbaTiles: gpuStats?.hotRgbaTiles ?? 0,
      engineGpuHotR8Tiles: gpuStats?.hotR8Tiles ?? 0,
      engineGpuAtlasPages: gpuStats?.atlasPages ?? 0,
      engineGpuEstimatedBytes: estimateGpuBytes(gpuStats),
      engineGpuTotalUploads: gpuStats?.uploads ?? 0,
      engineGpuTotalEvictions: gpuStats?.evictions ?? 0,
      recentOps,
    };
  }

  private endOpInternal(state: InternalOpState, status: PerfOpStatus): PerfOpRecord | null {
    if (state.ended) return null;
    state.ended = true;
    state.status = status;
    state.t1AbsMs = nowMs();

    const idx = this.activeOps.lastIndexOf(state);
    if (idx >= 0) this.activeOps.splice(idx, 1);

    const { uploadsDelta, evictionsDelta } = this.consumeGpuCounterDelta();
    if (uploadsDelta > 0 || evictionsDelta > 0) {
      state.counters.gpuUploads += uploadsDelta;
      state.counters.gpuEvictions += evictionsDelta;
    }
    const tileStats = this.provider.getTileStoreStats();
    if (tileStats) {
      state.counters.cpuTilesDelta = tileStats.tileCount - state.startCpuTiles;
    }

    this.lastCompletedOp = state;

    const framesBuf = this.recording && this.recordFrames ? this.recordFrames : this.standbyFrames;
    const originAbsMs = this.recording ? this.recordOriginAbsMs : this.standbyOriginAbsMs;
    const longTasks = this.recording ? this.recordLongTasks : this.standbyLongTasks;
    return this.materializeOpRecord(state, originAbsMs, framesBuf, longTasks);
  }

  private pushOpToStore(state: InternalOpState): void {
    if (this.recording) {
      this.recordOps.push(state);
    } else {
      this.standbyOps.push(state);
      if (this.standbyOps.length > MAX_STANDBY_OPS) {
        this.standbyOps.shift();
      }
    }
  }

  private addPhaseToState(state: InternalOpState, name: string, durMs: number): void {
    if (!Number.isFinite(durMs) || durMs < 0) return;
    let list = state.phaseSamples.get(name);
    if (!list) {
      list = [];
      state.phaseSamples.set(name, list);
    }
    list.push(durMs);
  }

  private getActiveOp(): InternalOpState | null {
    return this.activeOps.length > 0 ? this.activeOps[this.activeOps.length - 1] : null;
  }

  private getActiveContinuousOp(): InternalOpState | null {
    for (let i = this.activeOps.length - 1; i >= 0; i--) {
      if (this.activeOps[i].mode === 'continuous') return this.activeOps[i];
    }
    return null;
  }

  private getTrailingCompletedOp(currentAbsMs: number): InternalOpState | null {
    if (this.lastCompletedOp && currentAbsMs - this.lastCompletedOp.t1AbsMs <= RECENT_OP_ATTRIBUTION_WINDOW_MS) {
      return this.lastCompletedOp;
    }
    return null;
  }

  private getAttributionOp(currentAbsMs: number): InternalOpState | null {
    return this.getActiveOp() ?? this.getTrailingCompletedOp(currentAbsMs);
  }

  private materializeOpRecord(
    state: InternalOpState,
    originAbsMs: number,
    framesBuf: FrameRingBuffer,
    longTasks: readonly PerfLongTaskRecord[]
  ): PerfOpRecord {
    const t0Rel = Math.max(0, state.t0AbsMs - originAbsMs);
    const t1Abs = state.ended ? state.t1AbsMs : nowMs();
    const t1Rel = Math.max(t0Rel, t1Abs - originAbsMs);
    const phases: PerfOpRecord['phases'] = {};
    for (const [name, samples] of state.phaseSamples.entries()) {
      phases[name] = computePhaseStats(samples);
    }
    const frameSummary = framesBuf.computeOpFrameSummary(state.opId, t0Rel, t1Rel, longTasks, state.mode === 'oneshot');

    return {
      opId: state.opId,
      kind: state.kind,
      category: state.category,
      mode: state.mode,
      status: state.status,
      t0Ms: round2(t0Rel),
      durMs: round2(Math.max(0, t1Abs - state.t0AbsMs)),
      context: { ...state.context },
      params: { ...state.params },
      phases,
      counters: { ...state.counters },
      frameSummary,
    };
  }

  private sampleJsHeapIfNeeded(currentAbsMs: number): void {
    if (currentAbsMs - this.lastHeapSampleAbsMs < HEAP_SAMPLE_INTERVAL_MS) return;
    this.lastHeapSampleAbsMs = currentAbsMs;
    const heap = readJsHeap();
    this.cachedHeapUsedBytes = heap.used;
    this.cachedHeapTotalBytes = heap.total;
  }

  private syncGpuCounterBaseline(): void {
    const gpuStats = this.provider.getGpuCacheStats();
    this.prevGpuTotalUploads = gpuStats?.uploads ?? 0;
    this.prevGpuTotalEvictions = gpuStats?.evictions ?? 0;
  }

  private consumeGpuCounterDelta(): { uploadsDelta: number; evictionsDelta: number } {
    const gpuStats = this.provider.getGpuCacheStats();
    if (!gpuStats) return { uploadsDelta: 0, evictionsDelta: 0 };
    const uploadsDelta = Math.max(0, gpuStats.uploads - this.prevGpuTotalUploads);
    const evictionsDelta = Math.max(0, gpuStats.evictions - this.prevGpuTotalEvictions);
    this.prevGpuTotalUploads = gpuStats.uploads;
    this.prevGpuTotalEvictions = gpuStats.evictions;
    return { uploadsDelta, evictionsDelta };
  }

  private resetPendingInput(): void {
    this.pendingInputCount = 0;
    this.pendingFirstInputTs = Number.NaN;
    this.pendingStampSumMs = 0;
    this.pendingStampMaxMs = 0;
  }

  private attachLongTaskObserver(): void {
    if (this.longTaskObserver) return;
    if (typeof PerformanceObserver === 'undefined') return;
    try {
      const supported = (PerformanceObserver as unknown as { supportedEntryTypes?: string[] }).supportedEntryTypes;
      if (supported && !supported.includes('longtask')) return;

      const observer = new PerformanceObserver((list) => {
        if (!this.isCollecting()) return;
        const originAbsMs = this.recording ? this.recordOriginAbsMs : this.standbyOriginAbsMs;
        const target = this.recording ? this.recordLongTasks : this.standbyLongTasks;
        const currentOp = this.getAttributionOp(nowMs());
        const opId = currentOp?.opId ?? 0;

        for (const entry of list.getEntries()) {
          target.push({
            tMs: Math.max(0, entry.startTime - originAbsMs),
            durMs: entry.duration,
            opId,
          });
          if (target.length > MAX_LONGTASKS) {
            target.shift();
          }
        }
      });
      observer.observe({ entryTypes: ['longtask'] });
      this.longTaskObserver = observer;
    } catch {
      this.longTaskObserver = null;
    }
  }

  private detachLongTaskObserver(): void {
    if (!this.longTaskObserver) return;
    try {
      this.longTaskObserver.disconnect();
    } catch {
      // ignore
    }
    this.longTaskObserver = null;
  }

  private buildMemorySnapshotSync(tMs: number, procMem: ProcessMemoryInfo | null): PerfMemorySnapshot {
    const heap = readJsHeap();
    const tileStats = this.provider.getTileStoreStats();
    const gpuStats = this.provider.getGpuCacheStats();
    return {
      tMs: round2(tMs),
      jsHeapUsedBytes: heap.used,
      jsHeapTotalBytes: heap.total,
      processTotalRssBytes: procMem ? procMem.total_bytes : null,
      processMainRssBytes: procMem ? procMem.main_bytes : null,
      processChildrenRssBytes: procMem ? procMem.children_bytes : null,
      engineCpuTiles: tileStats?.tileCount ?? 0,
      engineCpuRawBytes: tileStats?.rawBytes ?? 0,
      engineCpuDeflatedBytes: tileStats?.deflatedBytes ?? 0,
      engineGpuHotRgbaTiles: gpuStats?.hotRgbaTiles ?? 0,
      engineGpuHotR8Tiles: gpuStats?.hotR8Tiles ?? 0,
      engineGpuAtlasPages: gpuStats?.atlasPages ?? 0,
      engineGpuEstimatedBytes: estimateGpuBytes(gpuStats),
    };
  }

  private async captureMemorySnapshotAsync(tMs: number): Promise<PerfMemorySnapshot> {
    let procMem: ProcessMemoryInfo | null = null;
    try {
      procMem = await this.provider.getProcessMemory();
    } catch {
      procMem = null;
    }
    return this.buildMemorySnapshotSync(tMs, procMem);
  }

  private async buildSessionMeta(frameCapacity: number, frameDroppedCount: number, uiFrozenDuringRecord: boolean): Promise<PerfSessionMeta> {
    let appVersion = '0.0.0';
    try {
      appVersion = await this.provider.getAppVersion();
    } catch {
      // ignore
    }

    const gl = this.provider.getGLContext();
    let vendor: string | null = null;
    let renderer: string | null = null;
    let version: string | null = null;
    let maxTextureSize = 0;
    let maxArrayTextureLayers = 0;

    if (gl && !gl.isContextLost()) {
      try {
        version = String(gl.getParameter(gl.VERSION) ?? '');
        maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
        maxArrayTextureLayers = Number(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS)) || 0;
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) ?? '');
          renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '');
        } else {
          vendor = String(gl.getParameter(gl.VENDOR) ?? '');
          renderer = String(gl.getParameter(gl.RENDERER) ?? '');
        }
      } catch {
        // ignore
      }
    }

    const doc = this.provider.getDocumentContext();
    const cfg = this.provider.getConfigSnapshot();
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const deviceMemoryGb =
      nav && typeof (nav as unknown as { deviceMemory?: number }).deviceMemory === 'number'
        ? (nav as unknown as { deviceMemory: number }).deviceMemory
        : null;

    return {
      app: {
        version: appVersion,
        mode: import.meta.env.DEV ? 'dev' : 'prod',
        enginePackage: '@sledge-pdm/engine',
      },
      runtime: {
        userAgent: nav?.userAgent ?? '',
        platform: this.provider.getRuntimePlatform(),
        hardwareConcurrency: nav?.hardwareConcurrency ?? 0,
        deviceMemoryGb,
        devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      },
      webgl: {
        vendor,
        renderer,
        version,
        maxTextureSize,
        maxArrayTextureLayers,
        gpuTimerSupported: this.isGpuTimerSupported(),
        gpuCacheMode: this.provider.getGpuCacheMode(),
      },
      config: {
        targetFPS: cfg.targetFPS,
        canvasRenderingMode: cfg.canvasRenderingMode,
        useRawMove: cfg.useRawMove,
      },
      document: {
        canvasWidth: doc.canvasW,
        canvasHeight: doc.canvasH,
        layerCount: doc.layerCount,
        visibleLayerCount: doc.visibleLayers,
        selectionActive: doc.selectionActive,
      },
      capture: {
        uiFrozenDuringRecord,
        frameCapacity,
        frameDroppedCount,
      },
    };
  }
}

export const perfCollector = new PerfCollector();

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function readJsHeap(): { used: number | null; total: number | null } {
  try {
    const mem = (performance as unknown as { memory?: { usedJSHeapSize?: number; totalJSHeapSize?: number } }).memory;
    if (mem && typeof mem.usedJSHeapSize === 'number') {
      return {
        used: mem.usedJSHeapSize,
        total: typeof mem.totalJSHeapSize === 'number' ? mem.totalJSHeapSize : null,
      };
    }
  } catch {
    // ignore
  }
  return { used: null, total: null };
}

function estimateGpuBytes(stats: GpuTileCacheStats | null): number {
  if (!stats) return 0;
  // Each atlas page holds up to 64 RGBA tiles when allocated; fallback to hotRgbaTiles if individual
  const rgbaBytes = stats.atlasPages > 0 ? stats.atlasPages * 64 * TILE_RGBA_BYTES : stats.hotRgbaTiles * TILE_RGBA_BYTES;
  const r8Bytes = stats.hotR8Tiles * TILE_R8_BYTES;
  return rgbaBytes + r8Bytes;
}

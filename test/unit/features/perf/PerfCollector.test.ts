import { describe, expect, it } from 'vitest';
import { PERF_LOG_SCHEMA_VERSION, PerfCollector, sanitizePerfLabel, type PerfRuntimeProvider } from '~/features/perf';
import { buildPerfLogFileName } from '~/features/perf/PerfExporter';

function createMockProvider() {
  let gpuUploads = 10;
  let gpuEvictions = 0;
  let cpuTiles = 4;

  const provider: PerfRuntimeProvider = {
    getAppVersion: async () => '0.2.2',
    getProcessMemory: async () => ({
      total_bytes: 200 * 1024 * 1024,
      main_bytes: 60 * 1024 * 1024,
      children_bytes: 140 * 1024 * 1024,
    }),
    getGLContext: () => null,
    getGpuCacheStats: () => ({
      hotRgbaTiles: 8,
      hotR8Tiles: 2,
      atlasPages: 1,
      freePoolSlots: 56,
      evictions: gpuEvictions,
      uploads: gpuUploads,
    }),
    getGpuCacheMode: () => 'array-atlas',
    getTileStoreStats: () => ({
      tileCount: cpuTiles,
      blobCount: 0,
      rawResidentTiles: cpuTiles,
      deflatedResidentTiles: 0,
      rawBytes: cpuTiles * 256 * 256 * 4,
      deflatedBytes: 0,
    }),
    getDocumentContext: () => ({
      canvasW: 1024,
      canvasH: 1024,
      layerCount: 3,
      visibleLayers: 2,
      selectionActive: false,
      zoom: 1.5,
    }),
    getConfigSnapshot: () => ({
      targetFPS: 60,
      canvasRenderingMode: 'adaptive',
      useRawMove: false,
    }),
    getRuntimePlatform: () => 'windows',
  };

  return {
    provider,
    bumpCounters(dUploads: number, dEvictions: number, dCpuTiles: number) {
      gpuUploads += dUploads;
      gpuEvictions += dEvictions;
      cpuTiles += dCpuTiles;
    },
  };
}

describe('features/perf/PerfCollector', () => {
  it('stays completely inert when disabled', () => {
    const collector = new PerfCollector();
    collector.setProvider(createMockProvider().provider);

    expect(collector.isCollecting()).toBe(false);
    expect(collector.beginOp({ kind: 'draw.stroke', category: 'draw', mode: 'continuous' })).toBeNull();

    const value = collector.measureOpSync({ kind: 'history.undo', category: 'history', mode: 'oneshot' }, (op) => {
      expect(op).toBeNull();
      return 42;
    });
    expect(value).toBe(42);
  });

  it('records operations, phases, counters, and frames into schema v1 document', async () => {
    const mock = createMockProvider();
    const collector = new PerfCollector();
    collector.setProvider(mock.provider);
    collector.setEnabled(true);

    collector.startRecording('sp7 brush 64!');
    expect(collector.isRecording()).toBe(true);

    const op = collector.beginOp({
      kind: 'draw.stroke',
      category: 'draw',
      mode: 'continuous',
      params: { brushSize: 64, brushShape: 'circle' },
    });
    expect(op).not.toBeNull();

    collector.recordPointerInput(performance.now() - 4);
    collector.recordStampTiming(5.2);
    op!.addPhase('stamp', 5.2);
    mock.bumpCounters(3, 1, 2);

    collector.onRenderFrame({
      rendered: true,
      composeMs: 2.1,
      stats: {
        drawCalls: 14,
        tilesEvaluated: 16,
        tilesRecomposed: 4,
        tilesCacheHit: 12,
        overlayUploads: 4,
      },
    });

    op!.addPhase('commitPatch', 6.4);
    op!.setParam('touchedTiles', 4);
    op!.end('completed');

    // Trailing commit render frame uploads newly committed tiles to the GPU atlas
    mock.bumpCounters(4, 0, 0);
    collector.onRenderFrame({
      rendered: true,
      composeMs: 0.8,
      stats: {
        drawCalls: 16,
        tilesEvaluated: 16,
        tilesRecomposed: 4,
        tilesCacheHit: 12,
        overlayUploads: 0,
      },
    });

    // Late thumbnail update shortly after commit should attribute to the stroke op
    collector.recordPhaseOnActiveOp('thumbnail', 3.5);

    const doc = await collector.stopRecording();
    expect(doc).not.toBeNull();
    expect(collector.isRecording()).toBe(false);
    expect(doc!.schemaVersion).toBe(PERF_LOG_SCHEMA_VERSION);
    expect(doc!.trigger).toBe('record');
    expect(doc!.label).toBe('sp7 brush 64!');
    expect(doc!.meta.app.version).toBe('0.2.2');
    expect(doc!.meta.document.canvasWidth).toBe(1024);
    expect(doc!.meta.capture.uiFrozenDuringRecord).toBe(true);
    expect(doc!.memorySnapshots.start.processTotalRssBytes).toBe(200 * 1024 * 1024);
    expect(doc!.memorySnapshots.end.engineCpuTiles).toBe(6);

    expect(doc!.ops).toHaveLength(1);
    const stroke = doc!.ops[0];
    expect(stroke.kind).toBe('draw.stroke');
    expect(stroke.params.brushSize).toBe(64);
    expect(stroke.params.touchedTiles).toBe(4);
    expect(stroke.phases.stamp.sumMs).toBe(5.2);
    expect(stroke.phases.compose.sumMs).toBe(2.9);
    expect(stroke.phases.commitPatch.sumMs).toBe(6.4);
    expect(stroke.phases.thumbnail.sumMs).toBe(3.5);
    expect(stroke.counters.tilesRecomposed).toBe(8);
    expect(stroke.counters.overlayUploads).toBe(4);
    expect(stroke.counters.gpuUploads).toBe(7);
    expect(stroke.counters.gpuEvictions).toBe(1);
    expect(stroke.counters.cpuTilesDelta).toBe(2);

    expect(doc!.frames.count).toBe(2);
    expect(doc!.frames.stampMsSum[0]).toBe(5.2);
    expect(doc!.frames.overlayUploads[0]).toBe(4);
    expect(doc!.frames.gpuUploads[1]).toBe(4);

    const fileName = buildPerfLogFileName(doc!);
    expect(fileName).toMatch(/^perf_\d{8}_\d{6}_record_sp7-brush-64\.perf\.json$/);
    expect(sanitizePerfLabel('  a/b:c  ')).toBe('a-b-c');
  });

  it('dumps recent standby window with trigger=dump', async () => {
    const mock = createMockProvider();
    const collector = new PerfCollector();
    collector.setProvider(mock.provider);
    collector.setEnabled(true);

    collector.measureOpSync({ kind: 'history.undo', category: 'history', mode: 'oneshot' }, (op) => {
      op?.addPhase('apply', 1.2);
    });
    collector.onRenderFrame({
      rendered: true,
      composeMs: 0.9,
      stats: {
        drawCalls: 4,
        tilesEvaluated: 4,
        tilesRecomposed: 1,
        tilesCacheHit: 3,
        overlayUploads: 0,
      },
    });

    const dump = await collector.dumpRecent(30, 'quick');
    expect(dump).not.toBeNull();
    expect(dump!.trigger).toBe('dump');
    expect(dump!.label).toBe('quick');
    expect(dump!.ops).toHaveLength(1);
    expect(dump!.ops[0].kind).toBe('history.undo');
    expect(dump!.frames.count).toBe(1);
  });

  it('does not attribute idle frames or activeOnly phases to completed ops, and resets lastCompletedOp on startRecording', async () => {
    const mock = createMockProvider();
    const collector = new PerfCollector();
    collector.setProvider(mock.provider);
    collector.setEnabled(true);

    // Finish a standby op immediately before starting a recording
    collector.measureOpSync({ kind: 'history.undo', category: 'history', mode: 'oneshot' }, (op) => {
      op?.addPhase('apply', 1.0);
    });

    collector.startRecording('clean-attribution');

    // First idle frame must NOT inherit the pre-recording standby opId
    collector.onRenderFrame({ rendered: false });

    const op = collector.beginOp({ kind: 'history.redo', category: 'history', mode: 'oneshot' });
    op!.addPhase('apply', 1.1);
    op!.end('completed');

    // Trailing rendered frame belongs to the completed op
    collector.onRenderFrame({
      rendered: true,
      composeMs: 0.7,
      stats: { drawCalls: 2, tilesEvaluated: 4, tilesRecomposed: 1, tilesCacheHit: 3, overlayUploads: 0 },
    });
    // Subsequent idle frames must NOT be tagged with the completed op's opId
    collector.onRenderFrame({ rendered: false });
    collector.onRenderFrame({ rendered: false });

    // activeOnly=true (e.g. hover svgOutline) must NOT pollute the completed op
    collector.recordPhaseOnActiveOp('svgOutline', 2.5, true);
    // default (trailing allowed, e.g. late thumbnail) still attributes to the completed op
    collector.recordPhaseOnActiveOp('thumbnail', 1.4);

    const doc = await collector.stopRecording();
    expect(doc).not.toBeNull();
    expect(doc!.frames.opId).toEqual([0, doc!.ops[0].opId, 0, 0]);
    expect(doc!.ops[0].phases.svgOutline).toBeUndefined();
    expect(doc!.ops[0].phases.thumbnail.sumMs).toBe(1.4);
    expect(doc!.ops[0].frameSummary.frameCount).toBe(1);

    // Recent Ops UI keeps finalized frameSummary from the recorded session, while dumpRecent stays aligned with standbyFrames
    const snap = collector.getLiveSnapshot();
    expect(snap.recentOps[0]?.opId).toBe(doc!.ops[0].opId);
    expect(snap.recentOps[0]?.frameSummary.frameCount).toBe(1);

    const dump = await collector.dumpRecent(30);
    expect(dump!.ops.some((o) => o.opId === doc!.ops[0].opId)).toBe(false);
  });

  it('handles cancelRecording and duplicate stopRecording safely while stopRecording is awaiting', async () => {
    let resolveMem!: (val: { total_bytes: number; main_bytes: number; children_bytes: number }) => void;
    const mock = createMockProvider();
    let memCalls = 0;
    const provider: PerfRuntimeProvider = {
      ...mock.provider,
      getProcessMemory: () => {
        memCalls++;
        if (memCalls === 1) {
          return Promise.resolve({ total_bytes: 100, main_bytes: 50, children_bytes: 50 });
        }
        return new Promise((resolve) => {
          resolveMem = resolve;
        });
      },
    };

    const collector = new PerfCollector();
    collector.setProvider(provider);
    collector.setEnabled(true);
    collector.startRecording('race-test');
    collector.onRenderFrame({ rendered: false });

    const p1 = collector.stopRecording();
    // Duplicate stop while first stop is in flight must return null immediately
    const p2 = collector.stopRecording();
    expect(await p2).toBeNull();

    // Cancelling while stopRecording is awaiting async memory snapshot must not throw and must discard result
    collector.cancelRecording();
    resolveMem({ total_bytes: 200, main_bytes: 100, children_bytes: 100 });
    expect(await p1).toBeNull();
    expect(collector.isRecording()).toBe(false);
  });
});

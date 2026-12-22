import { computeQuantiles, round2, round2OrNull } from './stats';
import type { PerfFramesSoA, PerfLongTaskRecord, PerfOpFrameSummary } from './types';

export interface FramePushInput {
  tMs: number;
  dtMs: number;
  opId: number;
  rendered: boolean;
  inputCount: number;
  inputToFrameMs: number;
  stampMsSum: number;
  stampMsMax: number;
  composeMs: number;
  drawCalls: number;
  tilesRecomposed: number;
  tilesCacheHit: number;
  gpuUploads: number;
  overlayUploads: number;
  jsHeapMb: number;
}

const DROPPED_16MS_THRESHOLD = 20;
const DROPPED_33MS_THRESHOLD = 36;

export class FrameRingBuffer {
  readonly capacity: number;

  private readonly t: Float64Array;
  private readonly dt: Float32Array;
  private readonly opId: Int32Array;
  private readonly rendered: Uint8Array;
  private readonly inputCount: Uint16Array;
  private readonly inputToFrameMs: Float32Array;
  private readonly stampMsSum: Float32Array;
  private readonly stampMsMax: Float32Array;
  private readonly composeMs: Float32Array;
  private readonly gpuMs: Float32Array;
  private readonly drawCalls: Uint16Array;
  private readonly tilesRecomposed: Uint16Array;
  private readonly tilesCacheHit: Uint16Array;
  private readonly gpuUploads: Uint16Array;
  private readonly overlayUploads: Uint16Array;
  private readonly jsHeapMb: Float32Array;

  private nextSeq = 0;
  private droppedCount = 0;

  constructor(capacity: number) {
    this.capacity = Math.max(16, Math.floor(capacity));
    this.t = new Float64Array(this.capacity);
    this.dt = new Float32Array(this.capacity);
    this.opId = new Int32Array(this.capacity);
    this.rendered = new Uint8Array(this.capacity);
    this.inputCount = new Uint16Array(this.capacity);
    this.inputToFrameMs = new Float32Array(this.capacity);
    this.stampMsSum = new Float32Array(this.capacity);
    this.stampMsMax = new Float32Array(this.capacity);
    this.composeMs = new Float32Array(this.capacity);
    this.gpuMs = new Float32Array(this.capacity);
    this.drawCalls = new Uint16Array(this.capacity);
    this.tilesRecomposed = new Uint16Array(this.capacity);
    this.tilesCacheHit = new Uint16Array(this.capacity);
    this.gpuUploads = new Uint16Array(this.capacity);
    this.overlayUploads = new Uint16Array(this.capacity);
    this.jsHeapMb = new Float32Array(this.capacity);
    this.gpuMs.fill(Number.NaN);
    this.inputToFrameMs.fill(Number.NaN);
    this.jsHeapMb.fill(Number.NaN);
  }

  getCount(): number {
    return Math.min(this.nextSeq, this.capacity);
  }

  getDroppedCount(): number {
    return this.droppedCount;
  }

  getTotalWritten(): number {
    return this.nextSeq;
  }

  clear(): void {
    this.nextSeq = 0;
    this.droppedCount = 0;
  }

  push(input: FramePushInput): number {
    const seq = this.nextSeq++;
    if (this.nextSeq > this.capacity) {
      this.droppedCount++;
    }
    const slot = seq % this.capacity;
    this.t[slot] = input.tMs;
    this.dt[slot] = input.dtMs;
    this.opId[slot] = input.opId;
    this.rendered[slot] = input.rendered ? 1 : 0;
    this.inputCount[slot] = clampU16(input.inputCount);
    this.inputToFrameMs[slot] = input.inputToFrameMs;
    this.stampMsSum[slot] = input.stampMsSum;
    this.stampMsMax[slot] = input.stampMsMax;
    this.composeMs[slot] = input.composeMs;
    this.gpuMs[slot] = Number.NaN;
    this.drawCalls[slot] = clampU16(input.drawCalls);
    this.tilesRecomposed[slot] = clampU16(input.tilesRecomposed);
    this.tilesCacheHit[slot] = clampU16(input.tilesCacheHit);
    this.gpuUploads[slot] = clampU16(input.gpuUploads);
    this.overlayUploads[slot] = clampU16(input.overlayUploads);
    this.jsHeapMb[slot] = input.jsHeapMb;
    return seq;
  }

  setGpuMs(seq: number, gpuMs: number): boolean {
    if (seq < 0 || seq >= this.nextSeq) return false;
    const oldestValidSeq = Math.max(0, this.nextSeq - this.capacity);
    if (seq < oldestValidSeq) return false;
    const slot = seq % this.capacity;
    this.gpuMs[slot] = gpuMs;
    return true;
  }

  getLatestGpuMs(lookback = 30): number | null {
    const count = this.getCount();
    const limit = Math.min(count, lookback);
    for (let i = 0; i < limit; i++) {
      const seq = this.nextSeq - 1 - i;
      const val = this.gpuMs[seq % this.capacity];
      if (Number.isFinite(val)) return round2(val);
    }
    return null;
  }

  getRecentDtStats(windowMs = 1000): { fps: number; avgMs: number; p95Ms: number; dropped16ms: number } {
    const count = this.getCount();
    if (count === 0) return { fps: 0, avgMs: 0, p95Ms: 0, dropped16ms: 0 };

    const latestT = this.t[(this.nextSeq - 1) % this.capacity];
    const cutoffT = latestT - windowMs;
    const dts: number[] = [];
    let dropped16ms = 0;

    for (let i = 0; i < count; i++) {
      const seq = this.nextSeq - 1 - i;
      const slot = seq % this.capacity;
      if (this.t[slot] < cutoffT && dts.length >= 2) break;
      const dt = this.dt[slot];
      if (dt > 0) {
        dts.push(dt);
        if (dt > DROPPED_16MS_THRESHOLD) dropped16ms++;
      }
    }

    const q = computeQuantiles(dts);
    if (!q || q.avg <= 0) return { fps: 0, avgMs: 0, p95Ms: 0, dropped16ms };
    return {
      fps: round2(1000 / q.avg),
      avgMs: q.avg,
      p95Ms: q.p95,
      dropped16ms,
    };
  }

  computeOpFrameSummary(opId: number, t0Ms: number, t1Ms: number, longTasks: readonly PerfLongTaskRecord[], isOneshot: boolean): PerfOpFrameSummary {
    const count = this.getCount();
    const startSeq = this.nextSeq - count;

    const dts: number[] = [];
    const lags: number[] = [];
    const composeCpus: number[] = [];
    const gpus: number[] = [];
    let renderedFrameCount = 0;
    let dropped16ms = 0;
    let dropped33ms = 0;

    // Include one trailing rendered frame after op end (max +50ms) so oneshot/commit render is attributed
    const trailingEndMs = t1Ms + 50;
    let capturedTrailing = false;

    for (let i = 0; i < count; i++) {
      const slot = (startSeq + i) % this.capacity;
      const ft = this.t[slot];
      const fOpId = this.opId[slot];

      let matched = fOpId === opId;
      if (!matched && !isOneshot && ft >= t0Ms && ft <= t1Ms) {
        matched = true;
      }
      if (!matched && !capturedTrailing && ft >= t1Ms && ft <= trailingEndMs && this.rendered[slot] === 1) {
        matched = true;
        capturedTrailing = true;
      }
      if (!matched && isOneshot && ft >= t0Ms && ft <= trailingEndMs && this.rendered[slot] === 1 && !capturedTrailing) {
        matched = true;
        capturedTrailing = true;
      }

      if (!matched) continue;

      const dt = this.dt[slot];
      if (dt > 0) {
        dts.push(dt);
        if (dt > DROPPED_16MS_THRESHOLD) dropped16ms++;
        if (dt > DROPPED_33MS_THRESHOLD) dropped33ms++;
      }
      const lag = this.inputToFrameMs[slot];
      if (Number.isFinite(lag)) lags.push(lag);

      if (this.rendered[slot] === 1) {
        renderedFrameCount++;
        composeCpus.push(this.composeMs[slot]);
        const g = this.gpuMs[slot];
        if (Number.isFinite(g)) gpus.push(g);
      }
    }

    let longTaskCount = 0;
    let longTaskMaxMs = 0;
    for (const lt of longTasks) {
      if (lt.opId === opId || (lt.tMs >= t0Ms && lt.tMs <= t1Ms)) {
        longTaskCount++;
        if (lt.durMs > longTaskMaxMs) longTaskMaxMs = lt.durMs;
      }
    }

    return {
      frameCount: dts.length,
      renderedFrameCount,
      dtMs: computeQuantiles(dts),
      inputToFrameMs: computeQuantiles(lags),
      composeCpuMs: computeQuantiles(composeCpus),
      gpuMs: computeQuantiles(gpus),
      gpuSampleCount: gpus.length,
      dropped16ms,
      dropped33ms,
      longTaskCount,
      longTaskMaxMs: round2(longTaskMaxMs),
    };
  }

  exportSoA(minTMs?: number, baseTMs = 0): PerfFramesSoA {
    const count = this.getCount();
    const startSeq = this.nextSeq - count;

    const t: number[] = [];
    const dt: number[] = [];
    const opId: number[] = [];
    const rendered: number[] = [];
    const inputCount: number[] = [];
    const inputToFrameMs: (number | null)[] = [];
    const stampMsSum: number[] = [];
    const stampMsMax: number[] = [];
    const composeMs: number[] = [];
    const gpuMs: (number | null)[] = [];
    const drawCalls: number[] = [];
    const tilesRecomposed: number[] = [];
    const tilesCacheHit: number[] = [];
    const gpuUploads: number[] = [];
    const overlayUploads: number[] = [];
    const jsHeapMb: (number | null)[] = [];

    for (let i = 0; i < count; i++) {
      const slot = (startSeq + i) % this.capacity;
      const ft = this.t[slot];
      if (minTMs !== undefined && ft < minTMs) continue;

      t.push(round2(ft - baseTMs));
      dt.push(round2(this.dt[slot]));
      opId.push(this.opId[slot]);
      rendered.push(this.rendered[slot]);
      inputCount.push(this.inputCount[slot]);
      inputToFrameMs.push(round2OrNull(this.inputToFrameMs[slot]));
      stampMsSum.push(round2(this.stampMsSum[slot]));
      stampMsMax.push(round2(this.stampMsMax[slot]));
      composeMs.push(round2(this.composeMs[slot]));
      gpuMs.push(round2OrNull(this.gpuMs[slot]));
      drawCalls.push(this.drawCalls[slot]);
      tilesRecomposed.push(this.tilesRecomposed[slot]);
      tilesCacheHit.push(this.tilesCacheHit[slot]);
      gpuUploads.push(this.gpuUploads[slot]);
      overlayUploads.push(this.overlayUploads[slot]);
      jsHeapMb.push(round2OrNull(this.jsHeapMb[slot]));
    }

    return {
      count: t.length,
      t,
      dt,
      opId,
      rendered,
      inputCount,
      inputToFrameMs,
      stampMsSum,
      stampMsMax,
      composeMs,
      gpuMs,
      drawCalls,
      tilesRecomposed,
      tilesCacheHit,
      gpuUploads,
      overlayUploads,
      jsHeapMb,
    };
  }
}

function clampU16(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  return v >= 65535 ? 65535 : Math.trunc(v);
}

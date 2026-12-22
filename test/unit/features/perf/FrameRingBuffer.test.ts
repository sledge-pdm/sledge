import { describe, expect, it } from 'vitest';
import { FrameRingBuffer } from '~/features/perf/FrameRingBuffer';

describe('features/perf/FrameRingBuffer', () => {
  it('writes column-oriented frames, patches GPU times by sequence, and exports SoA with nulls', () => {
    const buf = new FrameRingBuffer(16);

    const s0 = buf.push({
      tMs: 10.126,
      dtMs: 16.666,
      opId: 1,
      rendered: true,
      inputCount: 3,
      inputToFrameMs: 8.456,
      stampMsSum: 4.123,
      stampMsMax: 2.005,
      composeMs: 1.555,
      drawCalls: 12,
      tilesRecomposed: 4,
      tilesCacheHit: 8,
      gpuUploads: 2,
      overlayUploads: 4,
      jsHeapMb: 42.345,
    });
    const s1 = buf.push({
      tMs: 26.8,
      dtMs: 16.674,
      opId: 1,
      rendered: false,
      inputCount: 0,
      inputToFrameMs: Number.NaN,
      stampMsSum: 0,
      stampMsMax: 0,
      composeMs: 0,
      drawCalls: 0,
      tilesRecomposed: 0,
      tilesCacheHit: 0,
      gpuUploads: 0,
      overlayUploads: 0,
      jsHeapMb: Number.NaN,
    });

    expect(buf.setGpuMs(s0, 3.259)).toBe(true);
    expect(buf.setGpuMs(999, 1.0)).toBe(false);
    expect(buf.getLatestGpuMs()).toBe(3.26);

    const soa = buf.exportSoA();
    expect(soa.count).toBe(2);
    expect(soa.t).toEqual([10.13, 26.8]);
    expect(soa.rendered).toEqual([1, 0]);
    expect(soa.inputToFrameMs).toEqual([8.46, null]);
    expect(soa.gpuMs).toEqual([3.26, null]);
    expect(soa.jsHeapMb).toEqual([42.35, null]);
    expect(soa.overlayUploads).toEqual([4, 0]);
    expect(s1).toBe(1);
  });

  it('tracks dropped frames when wrapped and ignores stale sequence GPU writes', () => {
    const buf = new FrameRingBuffer(16);
    for (let i = 0; i < 20; i++) {
      buf.push({
        tMs: i * 16,
        dtMs: 16,
        opId: 0,
        rendered: true,
        inputCount: 0,
        inputToFrameMs: Number.NaN,
        stampMsSum: 0,
        stampMsMax: 0,
        composeMs: 1,
        drawCalls: 1,
        tilesRecomposed: 1,
        tilesCacheHit: 0,
        gpuUploads: 0,
        overlayUploads: 0,
        jsHeapMb: Number.NaN,
      });
    }

    expect(buf.getCount()).toBe(16);
    expect(buf.getDroppedCount()).toBe(4);
    expect(buf.setGpuMs(0, 5.0)).toBe(false);
    expect(buf.setGpuMs(3, 5.0)).toBe(false);
    expect(buf.setGpuMs(4, 5.5)).toBe(true);

    const soa = buf.exportSoA();
    expect(soa.count).toBe(16);
    expect(soa.t[0]).toBe(64);
    expect(soa.gpuMs[0]).toBe(5.5);
  });

  it('computes op frame summary including dropped frames, GPU quantiles, and long tasks', () => {
    const buf = new FrameRingBuffer(32);
    const s0 = buf.push({
      tMs: 100,
      dtMs: 16,
      opId: 7,
      rendered: true,
      inputCount: 2,
      inputToFrameMs: 10,
      stampMsSum: 3,
      stampMsMax: 2,
      composeMs: 2,
      drawCalls: 5,
      tilesRecomposed: 2,
      tilesCacheHit: 3,
      gpuUploads: 1,
      overlayUploads: 2,
      jsHeapMb: 50,
    });
    const s1 = buf.push({
      tMs: 140,
      dtMs: 40,
      opId: 7,
      rendered: true,
      inputCount: 4,
      inputToFrameMs: 28,
      stampMsSum: 15,
      stampMsMax: 6,
      composeMs: 5,
      drawCalls: 9,
      tilesRecomposed: 4,
      tilesCacheHit: 5,
      gpuUploads: 2,
      overlayUploads: 4,
      jsHeapMb: 51,
    });
    buf.setGpuMs(s0, 1.5);
    buf.setGpuMs(s1, 6.5);

    const summary = buf.computeOpFrameSummary(7, 95, 145, [{ tMs: 120, durMs: 62.4, opId: 7 }], false);
    expect(summary.frameCount).toBe(2);
    expect(summary.renderedFrameCount).toBe(2);
    expect(summary.dropped16ms).toBe(1);
    expect(summary.dropped33ms).toBe(1);
    expect(summary.gpuSampleCount).toBe(2);
    expect(summary.gpuMs?.max).toBe(6.5);
    expect(summary.inputToFrameMs?.max).toBe(28);
    expect(summary.longTaskCount).toBe(1);
    expect(summary.longTaskMaxMs).toBe(62.4);
  });
});

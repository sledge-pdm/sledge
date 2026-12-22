import { describe, expect, it } from 'vitest';
import { GpuTimer } from '~/features/perf/GpuTimer';

const TIME_ELAPSED_EXT = 0x88bf;
const GPU_DISJOINT_EXT = 0x8fbb;
const QUERY_RESULT_AVAILABLE = 0x8867;
const QUERY_RESULT = 0x8866;

interface FakeQuery {
  id: number;
  available: boolean;
  elapsedNs: number;
}

function createMockGl() {
  let nextId = 1;
  let disjointFlag = false;
  let disjointReads = 0;

  const queries: FakeQuery[] = [];
  let lastBegun: FakeQuery | null = null;
  const ext = { TIME_ELAPSED_EXT, GPU_DISJOINT_EXT };

  const gl = {
    QUERY_RESULT_AVAILABLE,
    QUERY_RESULT,
    isContextLost: () => false,
    getExtension: (name: string) => (name === 'EXT_disjoint_timer_query_webgl2' ? ext : null),
    createQuery: () => {
      const q: FakeQuery = { id: nextId++, available: false, elapsedNs: 0 };
      queries.push(q);
      return q as unknown as WebGLQuery;
    },
    deleteQuery: () => {},
    beginQuery: (_target: number, q: WebGLQuery) => {
      const fq = q as unknown as FakeQuery;
      fq.available = false;
      fq.elapsedNs = 0;
      lastBegun = fq;
    },
    endQuery: () => {},
    getParameter: (pname: number) => {
      if (pname === GPU_DISJOINT_EXT) {
        disjointReads++;
        const v = disjointFlag;
        disjointFlag = false;
        return v;
      }
      return 0;
    },
    getQueryParameter: (q: WebGLQuery, pname: number) => {
      const fq = q as unknown as FakeQuery;
      if (pname === QUERY_RESULT_AVAILABLE) return fq.available;
      if (pname === QUERY_RESULT) return fq.elapsedNs;
      return 0;
    },
  } as unknown as WebGL2RenderingContext;

  return {
    gl,
    queries,
    getLastBegun: () => lastBegun!,
    triggerDisjoint() {
      disjointFlag = true;
    },
    getDisjointReads: () => disjointReads,
  };
}

describe('features/perf/GpuTimer', () => {
  it('propagates GPU_DISJOINT_EXT to all in-flight pending queries without beginFrame clearing it', () => {
    const mock = createMockGl();
    const timer = new GpuTimer();
    timer.attach(mock.gl);

    // Frame 0 and Frame 1 in flight
    expect(timer.beginFrame(0)).toBe(true);
    timer.endFrame();
    const readsAfterFirstBegin = mock.getDisjointReads();

    // Trigger a disjoint event before Frame 1 begins; beginFrame must NOT clear it while Frame 0 is pending
    mock.triggerDisjoint();
    expect(timer.beginFrame(1)).toBe(true);
    expect(mock.getDisjointReads()).toBe(readsAfterFirstBegin);
    timer.endFrame();

    // Poll while neither query is available yet: disjoint bit is read & propagated to both queries 0 and 1
    const results: Array<[number, number]> = [];
    timer.poll((seq, ms) => results.push([seq, ms]));
    expect(results).toEqual([]);

    // Now both queries become available; both must be dropped because they spanned the disjoint event
    mock.queries[0].available = true;
    mock.queries[0].elapsedNs = 2_000_000;
    mock.queries[1].available = true;
    mock.queries[1].elapsedNs = 3_000_000;
    timer.poll((seq, ms) => results.push([seq, ms]));
    expect(results).toEqual([]);

    // Frame 2 started cleanly after disjoint should report normally
    expect(timer.beginFrame(2)).toBe(true);
    timer.endFrame();
    const q2 = mock.getLastBegun();
    q2.available = true;
    q2.elapsedNs = 1_500_000;
    timer.poll((seq, ms) => results.push([seq, ms]));
    expect(results).toEqual([[2, 1.5]]);
  });

  it('discards aborted frame queries without shifting frameSeq', () => {
    const mock = createMockGl();
    const timer = new GpuTimer();
    timer.attach(mock.gl);

    // Simulated failed render at frameSeq 0
    expect(timer.beginFrame(0)).toBe(true);
    timer.abortFrame();

    // Successful render at frameSeq 0 reuses query from freePool and reports on seq 0
    expect(timer.beginFrame(0)).toBe(true);
    timer.endFrame();
    mock.queries[0].available = true;
    mock.queries[0].elapsedNs = 500_000;

    const results: Array<[number, number]> = [];
    timer.poll((seq, ms) => results.push([seq, ms]));
    expect(results).toEqual([[0, 0.5]]);
  });
});

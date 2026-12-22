interface ExtDisjointTimerQueryWebGL2 {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

interface PendingQuery {
  query: WebGLQuery;
  frameSeq: number;
  disjoint: boolean;
}

const MAX_IN_FLIGHT_QUERIES = 12;

export class GpuTimer {
  private gl: WebGL2RenderingContext | null = null;
  private ext: ExtDisjointTimerQueryWebGL2 | null = null;
  private pending: PendingQuery[] = [];
  private freePool: WebGLQuery[] = [];
  private activeQuery: WebGLQuery | null = null;
  private activeFrameSeq = -1;
  private activeDisjoint = false;

  attach(gl: WebGL2RenderingContext | null): void {
    if (this.gl === gl) return;
    this.dispose();
    if (!gl || gl.isContextLost()) return;
    this.gl = gl;
    try {
      this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as ExtDisjointTimerQueryWebGL2 | null;
    } catch {
      this.ext = null;
    }
  }

  isSupported(): boolean {
    return this.gl !== null && this.ext !== null && !this.gl.isContextLost();
  }

  beginFrame(frameSeq: number): boolean {
    if (!this.isSupported() || this.activeQuery !== null) return false;
    if (this.pending.length >= MAX_IN_FLIGHT_QUERIES) return false;
    const gl = this.gl!;
    const ext = this.ext!;
    const query = this.freePool.pop() ?? gl.createQuery();
    if (!query) return false;

    try {
      // Only clear a stale disjoint flag when no queries are in flight so we never consume an active disjoint event before poll()
      if (this.pending.length === 0) {
        gl.getParameter(ext.GPU_DISJOINT_EXT);
      }
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      this.activeQuery = query;
      this.activeFrameSeq = frameSeq;
      this.activeDisjoint = false;
      return true;
    } catch {
      this.freePool.push(query);
      return false;
    }
  }

  endFrame(): void {
    if (!this.activeQuery || !this.gl || !this.ext || this.gl.isContextLost()) {
      this.activeQuery = null;
      this.activeFrameSeq = -1;
      this.activeDisjoint = false;
      return;
    }

    try {
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.pending.push({
        query: this.activeQuery,
        frameSeq: this.activeFrameSeq,
        disjoint: this.activeDisjoint,
      });
    } catch {
      this.freePool.push(this.activeQuery);
    } finally {
      this.activeQuery = null;
      this.activeFrameSeq = -1;
      this.activeDisjoint = false;
    }
  }

  abortFrame(): void {
    if (!this.activeQuery) return;
    if (this.gl && this.ext && !this.gl.isContextLost()) {
      try {
        this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      } catch {
        // ignore
      }
      this.freePool.push(this.activeQuery);
    }
    this.activeQuery = null;
    this.activeFrameSeq = -1;
    this.activeDisjoint = false;
  }

  poll(onResult: (frameSeq: number, gpuMs: number) => void): void {
    if (!this.gl || !this.ext || this.gl.isContextLost() || this.pending.length === 0) return;

    const gl = this.gl;
    this.propagateDisjointState();

    while (this.pending.length > 0) {
      const head = this.pending[0];
      let available = false;
      try {
        available = Boolean(gl.getQueryParameter(head.query, gl.QUERY_RESULT_AVAILABLE));
      } catch {
        this.pending.shift();
        this.freePool.push(head.query);
        continue;
      }

      if (!available) break;

      this.pending.shift();
      if (!head.disjoint) {
        try {
          const elapsedNs = Number(gl.getQueryParameter(head.query, gl.QUERY_RESULT));
          if (Number.isFinite(elapsedNs) && elapsedNs >= 0) {
            onResult(head.frameSeq, elapsedNs / 1e6);
          }
        } catch {
          // ignore broken query readback
        }
      }
      this.freePool.push(head.query);
    }
  }

  private propagateDisjointState(): void {
    if (!this.gl || !this.ext) return;
    let disjoint = false;
    try {
      disjoint = Boolean(this.gl.getParameter(this.ext.GPU_DISJOINT_EXT));
    } catch {
      disjoint = true;
    }
    if (!disjoint) return;
    if (this.activeQuery) {
      this.activeDisjoint = true;
    }
    for (const item of this.pending) {
      item.disjoint = true;
    }
  }

  discardPending(): void {
    if (this.activeQuery && this.gl && this.ext && !this.gl.isContextLost()) {
      try {
        this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      } catch {
        // ignore
      }
      this.freePool.push(this.activeQuery);
    }
    this.activeQuery = null;
    this.activeFrameSeq = -1;
    this.activeDisjoint = false;
    for (const item of this.pending) {
      this.freePool.push(item.query);
    }
    this.pending = [];
  }

  dispose(): void {
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      if (this.activeQuery && this.ext) {
        try {
          gl.endQuery(this.ext.TIME_ELAPSED_EXT);
        } catch {
          // ignore
        }
        try {
          gl.deleteQuery(this.activeQuery);
        } catch {
          // ignore
        }
      }
      for (const item of this.pending) {
        try {
          gl.deleteQuery(item.query);
        } catch {
          // ignore
        }
      }
      for (const q of this.freePool) {
        try {
          gl.deleteQuery(q);
        } catch {
          // ignore
        }
      }
    }
    this.gl = null;
    this.ext = null;
    this.activeQuery = null;
    this.activeFrameSeq = -1;
    this.activeDisjoint = false;
    this.pending = [];
    this.freePool = [];
  }
}

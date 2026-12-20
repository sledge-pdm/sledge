import {
  BlobId,
  computeChunkIdAsync,
  computeChunkIdSync,
  gzipDeflate,
  gzipDeflateAsync,
  gzipInflate,
  makeTileKey,
  parseTileKey,
  reassembleR8FromTiles,
  reassembleRgbaFromTiles,
  Rect2D,
  RGBA,
  Size2D,
  sliceR8ToTiles,
  sliceRgbaToTiles,
  SparseTileSurface,
  TILE_R8_BYTES,
  TILE_RGBA_BYTES,
  TILE_SIZE,
  TileFormat,
  TileId,
  TileKey,
  V3ChunkPayload,
  Vec2,
} from '@sledge-pdm/core';
import type { TileFrascoEngine } from '@sledge-pdm/frasco';

interface CpuTileRecord {
  readonly id: TileId;
  readonly format: TileFormat;
  raw?: Uint8Array;
  deflated?: Uint8Array;
  contentHash?: string;
}

interface BlobRecord {
  readonly id: BlobId;
  readonly codec: 'raw' | 'deflate';
  readonly rawSize: number;
  readonly bytes: Uint8Array;
}

function expectedTileBytes(format: TileFormat): number {
  return format === 'rgba8' ? TILE_RGBA_BYTES : TILE_R8_BYTES;
}

/**
 * Unified tile + blob backing store that works headlessly (pure CPU tiles for startup & Node unit tests)
 * and transparently bridges to an attached WebGL2 TileFrascoEngine once mounted.
 */
export class TileBacking {
  private readonly cpuTiles = new Map<TileId, CpuTileRecord>();
  private readonly blobs = new Map<BlobId, BlobRecord>();
  private engine: TileFrascoEngine | undefined;

  getEngine(): TileFrascoEngine | undefined {
    return this.engine;
  }

  /**
   * Attach a WebGL2 TileFrascoEngine and hydrate all currently known CPU tiles into its TileAssetStore.
   */
  attachEngine(engine: TileFrascoEngine): void {
    if (this.engine === engine) return;
    if (this.engine) {
      this.syncGpuOnlyTilesToCpu(this.engine);
    }
    this.engine = engine;

    for (const rec of this.cpuTiles.values()) {
      if (engine.tileStore.has(rec.id)) continue;
      if (rec.deflated) {
        engine.tileStore.registerFromChunk(rec.id, {
          kind: rec.format === 'rgba8' ? 'tile-rgba8' : 'tile-r8',
          codec: 'deflate',
          rawSize: expectedTileBytes(rec.format),
          bytes: rec.deflated,
        });
      } else if (rec.raw) {
        engine.tileStore.registerFromCpu(rec.raw, {
          id: rec.id,
          format: rec.format,
          uploadNow: false,
          compressNow: true,
        });
      }
    }
    // Single ownership: once migrated into engine.tileStore, drop duplicate CPU copies to avoid doubling RAM.
    this.cpuTiles.clear();
  }

  /**
   * Detach the WebGL2 TileFrascoEngine while preserving Warm CPU copies of all reachable tiles
   * so a subsequent mount or headless operation loses zero pixel data.
   */
  detachEngine(reachableTileIds?: ReadonlySet<string>): void {
    if (!this.engine) return;
    this.syncGpuOnlyTilesToCpu(this.engine, reachableTileIds);
    this.engine = undefined;
  }

  private syncGpuOnlyTilesToCpu(engine: TileFrascoEngine, reachableTileIds?: ReadonlySet<string>): void {
    if (!reachableTileIds) return;
    const glLost = engine.getGL().isContextLost();
    for (const id of reachableTileIds) {
      if (id.startsWith('blob:')) continue;
      if (this.cpuTiles.has(id)) continue;
      if (!engine.tileStore.has(id)) continue;
      try {
        const exported = engine.tileStore.exportChunkSync(id, glLost ? undefined : (slot) => engine.readTileSync(slot));
        const format: TileFormat = exported.payload.kind === 'tile-r8' ? 'r8' : 'rgba8';
        this.cpuTiles.set(id, {
          id,
          format,
          deflated: new Uint8Array(exported.payload.bytes),
          contentHash: exported.chunkId,
        });
      } catch {
        // Ignore tiles unrecoverable after lost context
      }
    }
  }

  /** Register a raw 256x256 tile from CPU bytes (content-addressed SHA-256 ID). */
  registerTileFromCpu(
    rawBytes: Uint8Array,
    format: TileFormat = 'rgba8',
    options?: { uploadNow?: boolean; pinnedIds?: ReadonlySet<TileId> }
  ): TileId {
    const id = computeChunkIdSync(format, rawBytes);
    if (this.engine) {
      if (!this.engine.tileStore.has(id)) {
        this.engine.tileStore.registerFromCpu(rawBytes, {
          id,
          format,
          uploadNow: options?.uploadNow ?? true,
          compressNow: true,
          pinnedIds: options?.pinnedIds,
        });
      } else if (options?.uploadNow && !this.engine.tileStore.isHot(id)) {
        this.engine.tileStore.ensureGpuSlotSync(id, options.pinnedIds);
      }
      return id;
    }

    if (!this.cpuTiles.has(id)) {
      this.cpuTiles.set(id, {
        id,
        format,
        raw: new Uint8Array(rawBytes),
        contentHash: id,
      });
    }
    return id;
  }

  /** Register a V3 chunk payload (tile-rgba8, tile-r8, or blob). */
  registerChunk(id: string, chunk: V3ChunkPayload): void {
    if (chunk.kind === 'blob') {
      if (!this.blobs.has(id)) {
        this.blobs.set(id, {
          id,
          codec: chunk.codec,
          rawSize: chunk.rawSize,
          bytes: new Uint8Array(chunk.bytes),
        });
      }
      return;
    }

    if (this.engine) {
      if (!this.engine.tileStore.has(id)) {
        this.engine.tileStore.registerFromChunk(id, chunk);
      }
      return;
    }

    const format: TileFormat = chunk.kind === 'tile-r8' ? 'r8' : 'rgba8';
    const isHashed = id.startsWith('rgba8:') || id.startsWith('r8:');
    if (!this.cpuTiles.has(id)) {
      this.cpuTiles.set(id, {
        id,
        format,
        deflated: chunk.codec === 'deflate' ? new Uint8Array(chunk.bytes) : undefined,
        raw: chunk.codec === 'raw' ? new Uint8Array(chunk.bytes) : undefined,
        contentHash: isHashed ? id : undefined,
      });
    }
  }

  /** Register raw binary blob (e.g. PNG/JPEG/WebP ImagePool image or snapshot thumbnail). */
  registerBlob(rawBytes: Uint8Array, codec: 'raw' | 'deflate' = 'raw'): BlobId {
    const id = computeChunkIdSync('blob', rawBytes);
    if (!this.blobs.has(id)) {
      this.blobs.set(id, {
        id,
        codec,
        rawSize: rawBytes.byteLength,
        bytes: codec === 'deflate' ? gzipDeflate(rawBytes) : new Uint8Array(rawBytes),
      });
    }
    return id;
  }

  /** Read uncompressed raw blob bytes by BlobId. */
  getBlobBytes(id: BlobId): Uint8Array | undefined {
    const rec = this.blobs.get(id);
    if (!rec) return undefined;
    if (rec.codec === 'deflate') return gzipInflate(rec.bytes);
    return new Uint8Array(rec.bytes);
  }

  /** Read raw stored BlobRecord payload (for V3 packing without re-compressing). */
  getBlobChunkPayload(id: BlobId): V3ChunkPayload | undefined {
    const rec = this.blobs.get(id);
    if (!rec) return undefined;
    return {
      kind: 'blob',
      codec: rec.codec,
      rawSize: rec.rawSize,
      bytes: rec.bytes,
    };
  }

  /** Slice a top-down RGBA8 buffer into an immutable content-addressed SparseTileSurface. */
  tileizeRgba(
    rgbaTopDown: Uint8Array | Uint8ClampedArray,
    size: Size2D,
    options?: { uploadNow?: boolean; pinnedIds?: ReadonlySet<TileId> }
  ): SparseTileSurface {
    const u8 =
      rgbaTopDown instanceof Uint8Array && !(rgbaTopDown instanceof Uint8ClampedArray)
        ? rgbaTopDown
        : new Uint8Array(rgbaTopDown.buffer, rgbaTopDown.byteOffset, rgbaTopDown.byteLength);
    const localPinned = options?.pinnedIds ? new Set<TileId>(options.pinnedIds) : new Set<TileId>();
    return sliceRgbaToTiles(u8, size, (tileRgba) => {
      const id = this.registerTileFromCpu(tileRgba, 'rgba8', {
        uploadNow: options?.uploadNow,
        pinnedIds: localPinned,
      });
      localPinned.add(id);
      return id;
    });
  }

  /**
   * Dirty-rect Copy-on-Write update of an existing RGBA8 SparseTileSurface from a full-canvas buffer.
   * Only tiles overlapping `dirtyRect` are sliced, hashed, compressed, and uploaded.
   */
  patchSurfaceRgba(
    baseSurface: SparseTileSurface,
    rgbaTopDown: Uint8Array | Uint8ClampedArray,
    size: Size2D,
    dirtyRect: Rect2D,
    options?: { uploadNow?: boolean; pinnedIds?: ReadonlySet<TileId> }
  ): SparseTileSurface {
    const x0 = Math.max(0, Math.floor(dirtyRect.x));
    const y0 = Math.max(0, Math.floor(dirtyRect.y));
    const x1 = Math.min(size.width, Math.ceil(dirtyRect.x + dirtyRect.width));
    const y1 = Math.min(size.height, Math.ceil(dirtyRect.y + dirtyRect.height));
    if (x1 <= x0 || y1 <= y0) return baseSurface;

    const u8 =
      rgbaTopDown instanceof Uint8Array && !(rgbaTopDown instanceof Uint8ClampedArray)
        ? rgbaTopDown
        : new Uint8Array(rgbaTopDown.buffer, rgbaTopDown.byteOffset, rgbaTopDown.byteLength);

    const nextTiles = new Map<TileKey, TileId>(baseSurface.tiles);
    const localPinned = new Set<TileId>(options?.pinnedIds);
    for (const id of baseSurface.tiles.values()) localPinned.add(id);

    const tx0 = Math.floor(x0 / TILE_SIZE);
    const ty0 = Math.floor(y0 / TILE_SIZE);
    const tx1 = Math.floor((x1 - 1) / TILE_SIZE);
    const ty1 = Math.floor((y1 - 1) / TILE_SIZE);

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const originX = tx * TILE_SIZE;
        const originY = ty * TILE_SIZE;
        const copyW = Math.min(TILE_SIZE, size.width - originX);
        const copyH = Math.min(TILE_SIZE, size.height - originY);
        if (copyW <= 0 || copyH <= 0) continue;

        const tileBuf = new Uint8Array(TILE_RGBA_BYTES);
        let nonZero = false;
        for (let row = 0; row < copyH; row++) {
          const srcOff = ((originY + row) * size.width + originX) * 4;
          const dstOff = row * TILE_SIZE * 4;
          const slice = u8.subarray(srcOff, srcOff + copyW * 4);
          tileBuf.set(slice, dstOff);
          if (!nonZero) {
            for (let i = 3; i < slice.length; i += 4) {
              if (slice[i] !== 0) {
                nonZero = true;
                break;
              }
            }
          }
        }

        const key = makeTileKey(tx, ty);
        if (!nonZero) {
          nextTiles.delete(key);
        } else {
          const id = this.registerTileFromCpu(tileBuf, 'rgba8', {
            uploadNow: options?.uploadNow,
            pinnedIds: localPinned,
          });
          localPinned.add(id);
          nextTiles.set(key, id);
        }
      }
    }

    return { tileSize: TILE_SIZE, format: 'rgba8', tiles: nextTiles };
  }

  /**
   * Dirty-tile Copy-on-Write update by comparing `beforeRgba` vs `afterRgba` per tile (32-bit word compare).
   * Untouched tiles skip SHA-256 hashing, zlib compression, and GPU upload entirely.
   */
  patchSurfaceFromDiff(
    baseSurface: SparseTileSurface,
    beforeRgba: Uint8Array | Uint8ClampedArray,
    afterRgba: Uint8Array | Uint8ClampedArray,
    size: Size2D,
    options?: { uploadNow?: boolean; pinnedIds?: ReadonlySet<TileId> }
  ): SparseTileSurface {
    const beforeU8 =
      beforeRgba instanceof Uint8Array && !(beforeRgba instanceof Uint8ClampedArray)
        ? beforeRgba
        : new Uint8Array(beforeRgba.buffer, beforeRgba.byteOffset, beforeRgba.byteLength);
    const afterU8 =
      afterRgba instanceof Uint8Array && !(afterRgba instanceof Uint8ClampedArray)
        ? afterRgba
        : new Uint8Array(afterRgba.buffer, afterRgba.byteOffset, afterRgba.byteLength);

    const canU32 = beforeU8.byteOffset % 4 === 0 && afterU8.byteOffset % 4 === 0 && beforeU8.byteLength === afterU8.byteLength;
    const before32 = canU32 ? new Uint32Array(beforeU8.buffer, beforeU8.byteOffset, beforeU8.byteLength >>> 2) : undefined;
    const after32 = canU32 ? new Uint32Array(afterU8.buffer, afterU8.byteOffset, afterU8.byteLength >>> 2) : undefined;

    const tilesX = Math.ceil(size.width / TILE_SIZE);
    const tilesY = Math.ceil(size.height / TILE_SIZE);
    const nextTiles = new Map<TileKey, TileId>(baseSurface.tiles);
    const localPinned = new Set<TileId>(options?.pinnedIds);
    for (const id of baseSurface.tiles.values()) localPinned.add(id);

    let anyTileChanged = false;
    for (let ty = 0; ty < tilesY; ty++) {
      for (let tx = 0; tx < tilesX; tx++) {
        const originX = tx * TILE_SIZE;
        const originY = ty * TILE_SIZE;
        const copyW = Math.min(TILE_SIZE, size.width - originX);
        const copyH = Math.min(TILE_SIZE, size.height - originY);
        if (copyW <= 0 || copyH <= 0) continue;

        let changed = false;
        if (before32 && after32) {
          for (let row = 0; row < copyH && !changed; row++) {
            const start = (originY + row) * size.width + originX;
            const end = start + copyW;
            for (let p = start; p < end; p++) {
              if (before32[p] !== after32[p]) {
                changed = true;
                break;
              }
            }
          }
        } else {
          for (let row = 0; row < copyH && !changed; row++) {
            const start = ((originY + row) * size.width + originX) * 4;
            const end = start + copyW * 4;
            for (let b = start; b < end; b++) {
              if (beforeU8[b] !== afterU8[b]) {
                changed = true;
                break;
              }
            }
          }
        }

        if (!changed) continue;
        anyTileChanged = true;

        const tileBuf = new Uint8Array(TILE_RGBA_BYTES);
        let nonZero = false;
        for (let row = 0; row < copyH; row++) {
          const srcOff = ((originY + row) * size.width + originX) * 4;
          const dstOff = row * TILE_SIZE * 4;
          const slice = afterU8.subarray(srcOff, srcOff + copyW * 4);
          tileBuf.set(slice, dstOff);
          if (!nonZero) {
            for (let i = 3; i < slice.length; i += 4) {
              if (slice[i] !== 0) {
                nonZero = true;
                break;
              }
            }
          }
        }

        const key = makeTileKey(tx, ty);
        if (!nonZero) {
          nextTiles.delete(key);
        } else {
          const id = this.registerTileFromCpu(tileBuf, 'rgba8', {
            uploadNow: options?.uploadNow,
            pinnedIds: localPinned,
          });
          localPinned.add(id);
          nextTiles.set(key, id);
        }
      }
    }

    return anyTileChanged ? { tileSize: TILE_SIZE, format: 'rgba8', tiles: nextTiles } : baseSurface;
  }

  /**
   * Dirty-tile deletion of pixels where `mask01` is non-zero.
   * Only non-empty tiles overlapping non-zero mask pixels are read, modified, and re-hashed.
   */
  deleteSelectionInSurface(
    baseSurface: SparseTileSurface,
    mask01: Uint8Array,
    size: Size2D,
    options?: { uploadNow?: boolean; pinnedIds?: ReadonlySet<TileId> }
  ): SparseTileSurface {
    if (baseSurface.tiles.size === 0) return baseSurface;
    const { width, height } = size;
    const nextTiles = new Map<TileKey, TileId>(baseSurface.tiles);
    const localPinned = new Set<TileId>(options?.pinnedIds);
    for (const id of baseSurface.tiles.values()) localPinned.add(id);

    let anyChanged = false;
    for (const [key, oldId] of baseSurface.tiles.entries()) {
      const { tx, ty } = parseTileKey(key);
      const originX = tx * TILE_SIZE;
      const originY = ty * TILE_SIZE;
      const copyW = Math.min(TILE_SIZE, width - originX);
      const copyH = Math.min(TILE_SIZE, height - originY);
      if (copyW <= 0 || copyH <= 0) continue;

      let maskHitsTile = false;
      for (let row = 0; row < copyH && !maskHitsTile; row++) {
        const mStart = (originY + row) * width + originX;
        const mEnd = mStart + copyW;
        for (let m = mStart; m < mEnd; m++) {
          if (mask01[m] !== 0) {
            maskHitsTile = true;
            break;
          }
        }
      }
      if (!maskHitsTile) continue;

      const tileBuf = this.getTileRawSync(oldId);
      let tileMutated = false;
      let nonZero = false;

      for (let row = 0; row < copyH; row++) {
        const mRow = (originY + row) * width + originX;
        const tRow = row * TILE_SIZE;
        for (let col = 0; col < copyW; col++) {
          const off = (tRow + col) * 4;
          if (mask01[mRow + col] !== 0) {
            if (tileBuf[off] !== 0 || tileBuf[off + 1] !== 0 || tileBuf[off + 2] !== 0 || tileBuf[off + 3] !== 0) {
              tileBuf[off] = 0;
              tileBuf[off + 1] = 0;
              tileBuf[off + 2] = 0;
              tileBuf[off + 3] = 0;
              tileMutated = true;
            }
          } else if (tileBuf[off + 3] !== 0) {
            nonZero = true;
          }
        }
      }

      if (!tileMutated) continue;
      anyChanged = true;
      if (!nonZero) {
        nextTiles.delete(key);
      } else {
        const id = this.registerTileFromCpu(tileBuf, 'rgba8', {
          uploadNow: options?.uploadNow,
          pinnedIds: localPinned,
        });
        localPinned.add(id);
        nextTiles.set(key, id);
      }
    }

    return anyChanged ? { tileSize: TILE_SIZE, format: 'rgba8', tiles: nextTiles } : baseSurface;
  }

  /**
   * Pure-CPU dirty-tile FloatingMove commit matching TileFrascoEngine.commitFloatingToSurfaceSync bit-for-bit.
   */
  commitFloatingSurfaceCpu(
    baseSurface: SparseTileSurface,
    liftedMask: SparseTileSurface,
    floatingPixels: Uint8Array,
    floatingSize: Size2D,
    origin: Vec2,
    offset: Vec2,
    size: Size2D
  ): SparseTileSurface {
    const dirtyKeys = new Set<TileKey>();
    for (const key of liftedMask.tiles.keys()) dirtyKeys.add(key);

    const { width, height } = size;
    const dx = Math.round(origin.x + offset.x);
    const dy = Math.round(origin.y + offset.y);
    const x0 = Math.max(0, dx);
    const y0 = Math.max(0, dy);
    const x1 = Math.min(width, dx + floatingSize.width);
    const y1 = Math.min(height, dy + floatingSize.height);
    if (x1 > x0 && y1 > y0) {
      const tx0 = Math.floor(x0 / TILE_SIZE);
      const ty0 = Math.floor(y0 / TILE_SIZE);
      const tx1 = Math.floor((x1 - 1) / TILE_SIZE);
      const ty1 = Math.floor((y1 - 1) / TILE_SIZE);
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          dirtyKeys.add(makeTileKey(tx, ty));
        }
      }
    }

    if (dirtyKeys.size === 0) return baseSurface;
    const nextTiles = new Map<TileKey, TileId>(baseSurface.tiles);

    for (const key of dirtyKeys) {
      const { tx, ty } = parseTileKey(key);
      const originX = tx * TILE_SIZE;
      const originY = ty * TILE_SIZE;
      const copyW = Math.min(TILE_SIZE, width - originX);
      const copyH = Math.min(TILE_SIZE, height - originY);
      if (copyW <= 0 || copyH <= 0) continue;

      const oldId = baseSurface.tiles.get(key);
      const tileBuf = oldId ? this.getTileRawSync(oldId) : new Uint8Array(TILE_RGBA_BYTES);

      const liftId = liftedMask.tiles.get(key);
      if (liftId) {
        const liftTile = this.getTileRawSync(liftId);
        for (let ly = 0; ly < copyH; ly++) {
          const rowBase = ly * TILE_SIZE;
          for (let lx = 0; lx < copyW; lx++) {
            if (liftTile[rowBase + lx] > 127) {
              const off = (rowBase + lx) * 4;
              tileBuf[off] = 0;
              tileBuf[off + 1] = 0;
              tileBuf[off + 2] = 0;
              tileBuf[off + 3] = 0;
            }
          }
        }
      }

      const ix0 = Math.max(originX, dx);
      const iy0 = Math.max(originY, dy);
      const ix1 = Math.min(originX + copyW, dx + floatingSize.width);
      const iy1 = Math.min(originY + copyH, dy + floatingSize.height);
      if (ix1 > ix0 && iy1 > iy0) {
        for (let cy = iy0; cy < iy1; cy++) {
          const sy = cy - dy;
          const ly = cy - originY;
          for (let cx = ix0; cx < ix1; cx++) {
            const sx = cx - dx;
            const sOff = (sy * floatingSize.width + sx) * 4;
            const sa = floatingPixels[sOff + 3] / 255;
            if (sa <= 0) continue;

            const dOff = (ly * TILE_SIZE + (cx - originX)) * 4;
            const da = tileBuf[dOff + 3] / 255;
            const outA = sa + da * (1 - sa);
            if (outA <= 0) continue;

            const invSa = 1 - sa;
            tileBuf[dOff] = Math.min(255, Math.round((floatingPixels[sOff] * sa + tileBuf[dOff] * da * invSa) / outA));
            tileBuf[dOff + 1] = Math.min(255, Math.round((floatingPixels[sOff + 1] * sa + tileBuf[dOff + 1] * da * invSa) / outA));
            tileBuf[dOff + 2] = Math.min(255, Math.round((floatingPixels[sOff + 2] * sa + tileBuf[dOff + 2] * da * invSa) / outA));
            tileBuf[dOff + 3] = Math.min(255, Math.round(outA * 255));
          }
        }
      }

      let nonZero = false;
      for (let ly = 0; ly < copyH && !nonZero; ly++) {
        const rowOff = ly * TILE_SIZE * 4;
        for (let lx = 0; lx < copyW; lx++) {
          if (tileBuf[rowOff + lx * 4 + 3] !== 0) {
            nonZero = true;
            break;
          }
        }
      }

      if (!nonZero) {
        nextTiles.delete(key);
      } else {
        const id = this.registerTileFromCpu(tileBuf, 'rgba8');
        nextTiles.set(key, id);
      }
    }

    return { tileSize: TILE_SIZE, format: 'rgba8', tiles: nextTiles };
  }

  /** Slice a top-down R8 mask (0/1 or 0..255) into an immutable SparseTileSurface (format: 'r8'). */
  tileizeR8(
    maskTopDown: Uint8Array,
    size: Size2D,
    options?: { normalizeTo255?: boolean; uploadNow?: boolean; pinnedIds?: ReadonlySet<TileId> }
  ): SparseTileSurface {
    return sliceR8ToTiles(maskTopDown, size, (tileR8) => this.registerTileFromCpu(tileR8, 'r8', options), {
      normalizeTo255: options?.normalizeTo255 ?? true,
    });
  }

  /** Synchronously read uncompressed top-down bytes of a single tile. */
  getTileRawSync(id: TileId): Uint8Array {
    const engine = this.engine;
    if (engine && engine.tileStore.has(id)) {
      return engine.tileStore.getRawBytesSync(id, (slot) => engine.readTileSync(slot));
    }
    const cpu = this.cpuTiles.get(id);
    if (!cpu) {
      throw new Error(`TileBacking.getTileRawSync: unknown tile id ${id}`);
    }
    if (cpu.raw) return new Uint8Array(cpu.raw);
    if (cpu.deflated) return gzipInflate(cpu.deflated);
    throw new Error(`TileBacking.getTileRawSync: tile ${id} has no raw or deflated data`);
  }

  /** Synchronously assemble a SparseTileSurface ('rgba8') into a top-down Uint8ClampedArray. */
  materializeRgbaSync(surface: SparseTileSurface, size: Size2D): Uint8ClampedArray {
    if (surface.tiles.size === 0) {
      return new Uint8ClampedArray(size.width * size.height * 4);
    }
    if (this.engine && !this.engine.getGL().isContextLost()) {
      const raw = this.engine.materializeSurfaceSync(surface, size);
      return new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength);
    }
    const raw = reassembleRgbaFromTiles(surface, size, (id) => this.getTileRawSync(id));
    return new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength);
  }

  /** Asynchronously assemble a SparseTileSurface ('rgba8') into a top-down Uint8ClampedArray. */
  async materializeRgbaAsync(surface: SparseTileSurface, size: Size2D): Promise<Uint8ClampedArray> {
    if (surface.tiles.size === 0) {
      return new Uint8ClampedArray(size.width * size.height * 4);
    }
    if (this.engine && !this.engine.getGL().isContextLost()) {
      const raw = await this.engine.materializeSurface(surface, size);
      return new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength);
    }
    const raw = reassembleRgbaFromTiles(surface, size, (id) => this.getTileRawSync(id));
    return new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength);
  }

  /** Synchronously assemble an R8 SparseTileSurface into a top-down mask (0/1 if binary=true, else 0..255). */
  materializeR8Sync(surface: SparseTileSurface, size: Size2D, binary = true): Uint8Array {
    const full = reassembleR8FromTiles(surface, size, (id) => this.getTileRawSync(id));
    if (binary) {
      for (let i = 0; i < full.length; i++) {
        full[i] = full[i] > 0 ? 1 : 0;
      }
    }
    return full;
  }

  /** O(1) single-pixel read (reads at most 1 tile, never full canvas). */
  readPixelSync(surface: SparseTileSurface, size: Size2D, x: number, y: number): RGBA {
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= size.width || py >= size.height) {
      return [0, 0, 0, 0];
    }
    if (this.engine && !this.engine.getGL().isContextLost()) {
      return this.engine.readPixelSync(surface, size, px, py);
    }
    const tx = Math.floor(px / TILE_SIZE);
    const ty = Math.floor(py / TILE_SIZE);
    const tileId = surface.tiles.get(makeTileKey(tx, ty));
    if (!tileId) return [0, 0, 0, 0];
    const raw = this.getTileRawSync(tileId);
    const lx = px - tx * TILE_SIZE;
    const ly = py - ty * TILE_SIZE;
    const off = (ly * TILE_SIZE + lx) * 4;
    return [raw[off], raw[off + 1], raw[off + 2], raw[off + 3]];
  }

  /** Export a tile or blob chunk as canonical SHA-256 content-addressed V3ChunkPayload (async). */
  async exportChunkAsync(id: string): Promise<{ chunkId: string; payload: V3ChunkPayload }> {
    if (id.startsWith('blob:')) {
      const payload = this.getBlobChunkPayload(id);
      if (!payload) throw new Error(`TileBacking.exportChunkAsync: missing blob ${id}`);
      return { chunkId: id, payload };
    }

    const engine = this.engine;
    if (engine && engine.tileStore.has(id)) {
      const fallback = engine.getGL().isContextLost() ? undefined : (slot: Parameters<typeof engine.readTileSync>[0]) => engine.readTileSync(slot);
      return engine.tileStore.exportChunkAsync(id, fallback);
    }

    const cpu = this.cpuTiles.get(id);
    if (!cpu) {
      throw new Error(`TileBacking.exportChunkAsync: missing tile ${id}`);
    }
    if (!cpu.deflated) {
      if (!cpu.raw) throw new Error(`TileBacking.exportChunkAsync: tile ${id} has no data`);
      cpu.deflated = await gzipDeflateAsync(cpu.raw);
      cpu.contentHash = cpu.contentHash ?? (await computeChunkIdAsync(cpu.format, cpu.raw));
      cpu.raw = undefined;
    } else if (!cpu.contentHash) {
      const raw = gzipInflate(cpu.deflated);
      cpu.contentHash = await computeChunkIdAsync(cpu.format, raw);
    }

    return {
      chunkId: cpu.contentHash,
      payload: {
        kind: cpu.format === 'rgba8' ? 'tile-rgba8' : 'tile-r8',
        codec: 'deflate',
        rawSize: expectedTileBytes(cpu.format),
        bytes: cpu.deflated,
      },
    };
  }

  /** Wait for any pending GPU PBO readbacks and tile compressions before save/inspection. */
  async waitAllWarm(): Promise<void> {
    if (this.engine) {
      await this.engine.waitAllWarm();
    }
  }

  /** Mark-and-sweep GC across CPU tiles, blobs, and attached GPU TileAssetStore. */
  collectGarbage(reachableIds: ReadonlySet<string>): number {
    let freed = 0;
    for (const id of this.cpuTiles.keys()) {
      if (!reachableIds.has(id)) {
        this.cpuTiles.delete(id);
        freed++;
      }
    }
    for (const id of this.blobs.keys()) {
      if (!reachableIds.has(id)) {
        this.blobs.delete(id);
        freed++;
      }
    }
    if (this.engine) {
      const tileOnly = new Set<string>();
      for (const id of reachableIds) {
        if (!id.startsWith('blob:')) tileOnly.add(id);
      }
      freed += this.engine.tileStore.collectGarbage(tileOnly);
    }
    return freed;
  }

  /** Clear all CPU/blob records and GC attached GPU store. */
  clear(): void {
    this.cpuTiles.clear();
    this.blobs.clear();
    if (this.engine) {
      this.engine.tileStore.collectGarbage(new Set());
      this.engine.invalidateCompositeCache();
    }
  }
}

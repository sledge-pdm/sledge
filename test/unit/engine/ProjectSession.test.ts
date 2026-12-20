import { BlendMode, gzipDeflate, LayerType, loadSledgeProjectBytes, RGBA, unpackProjectV3, type ProjectV2 } from '@sledge-pdm/core';
import { describe, expect, it, vi } from 'vitest';
import { ProjectSession } from '~/engine';
import { packr } from '~/utils/msgpackr';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSolidBuffer(width: number, height: number, rgba: RGBA): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    out[i * 4 + 0] = rgba[0];
    out[i * 4 + 1] = rgba[1];
    out[i * 4 + 2] = rgba[2];
    out[i * 4 + 3] = rgba[3];
  }
  return out;
}

function setPixel(buf: Uint8ClampedArray, width: number, x: number, y: number, rgba: RGBA): void {
  const off = (y * width + x) * 4;
  buf[off + 0] = rgba[0];
  buf[off + 1] = rgba[1];
  buf[off + 2] = rgba[2];
  buf[off + 3] = rgba[3];
}

function getPixel(buf: Uint8ClampedArray | Uint8Array, width: number, x: number, y: number): RGBA {
  const off = (y * width + x) * 4;
  return [buf[off + 0], buf[off + 1], buf[off + 2], buf[off + 3]];
}

describe('ProjectSession (unit / headless V3 engine)', () => {
  it('supports zero-copy layer duplication via structural tile sharing without aliasing mutations', () => {
    const session = new ProjectSession();
    session.initNewProject({ width: 300, height: 300 }, { sledgeVersion: '1.0.0' });
    const l1 = session.getState().layers[0];

    const buf = new Uint8ClampedArray(300 * 300 * 4);
    setPixel(buf, 300, 10, 10, [255, 0, 0, 255]);
    setPixel(buf, 300, 280, 280, [0, 255, 0, 255]);
    session.replaceLayerPixels(l1.id, buf, { register: true });

    const srcSurface = session.getLayer(l1.id)!.surface;
    expect(srcSurface.tiles.size).toBe(2); // (0,0) and (1,1)

    const dup = session.addLayer(0, { name: 'dup' }, { initSurface: srcSurface, register: true });
    expect(dup.surface).toBe(srcSurface);
    expect(Array.from(dup.surface.tiles.entries())).toEqual(Array.from(srcSurface.tiles.entries()));

    // Mutate only the duplicate; original must stay intact
    const mutated = new Uint8ClampedArray(buf);
    setPixel(mutated, 300, 10, 10, [0, 0, 255, 255]);
    session.replaceLayerPixels(dup.id, mutated, { register: true });

    expect(session.readPixelSync(dup.id, 10, 10)).toEqual([0, 0, 255, 255]);
    expect(session.readPixelSync(l1.id, 10, 10)).toEqual([255, 0, 0, 255]);
    // Untouched tile (1,1) is STILL structurally shared!
    expect(session.getLayer(dup.id)!.surface.tiles.get('1,1')).toBe(session.getLayer(l1.id)!.surface.tiles.get('1,1'));
  });

  it('merges layers atomically with W3C Porter-Duff alpha (no semi-transparent darkening)', () => {
    const session = new ProjectSession();
    session.initNewProject({ width: 4, height: 4 }, { sledgeVersion: '1.0.0' });
    const bottom = session.getState().layers[0];
    const top = session.addLayer(0, { name: 'top' }, { register: false });

    // Semi-transparent pure red over completely transparent backdrop
    session.replaceLayerPixels(top.id, makeSolidBuffer(4, 4, [255, 0, 0, 128]), { register: false });
    session.replaceLayerPixels(bottom.id, new Uint8ClampedArray(4 * 4 * 4), { register: false });
    session.clearHistory();

    expect(session.mergeToBelowLayer(top.id, bottom.id, { register: true })).toBe(true);
    expect(session.getState().layers).toHaveLength(1);
    expect(session.getState().layers[0].id).toBe(bottom.id);

    // Must NOT darken to [128, 0, 0, 128]
    const mergedPixel = session.readPixelSync(bottom.id, 0, 0)!;
    expect(mergedPixel[0]).toBeGreaterThanOrEqual(253);
    expect(mergedPixel[1]).toBe(0);
    expect(mergedPixel[2]).toBe(0);
    expect(mergedPixel[3]).toBe(128);

    // Atomic single-step Undo restores both layers
    expect(session.undo()).toBe(true);
    expect(session.getState().layers).toHaveLength(2);
    expect(session.readPixelSync(top.id, 0, 0)).toEqual([255, 0, 0, 128]);
    expect(session.readPixelSync(bottom.id, 0, 0)).toEqual([0, 0, 0, 0]);
  });

  it('atomically rotates non-square canvas 90 deg CW and CCW in one revision', () => {
    const session = new ProjectSession();
    session.initNewProject({ width: 4, height: 2 }, { sledgeVersion: '1.0.0' });
    const layerId = session.getState().layers[0].id;

    // Place red pixel at top-left (x=0, y=0) and blue pixel at (x=3, y=0)
    const buf = new Uint8ClampedArray(4 * 2 * 4);
    setPixel(buf, 4, 0, 0, [255, 0, 0, 255]);
    setPixel(buf, 4, 3, 0, [0, 0, 255, 255]);
    session.replaceLayerPixels(layerId, buf, { register: false });
    session.clearHistory();

    // CW on 4x2 -> 2x4: (x, y) -> (h - 1 - y, x) => (0,0)->(1,0), (3,0)->(1,3)
    expect(session.rotateCanvas90('cw', { register: true })).toBe(true);
    expect(session.getState().canvasSize).toEqual({ width: 2, height: 4 });
    expect(session.readPixelSync(layerId, 1, 0)).toEqual([255, 0, 0, 255]);
    expect(session.readPixelSync(layerId, 1, 3)).toEqual([0, 0, 255, 255]);

    // Single undo restores both size and pixels
    expect(session.undo()).toBe(true);
    expect(session.getState().canvasSize).toEqual({ width: 4, height: 2 });
    expect(session.readPixelSync(layerId, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(session.readPixelSync(layerId, 3, 0)).toEqual([0, 0, 255, 255]);

    // CCW on 4x2 -> 2x4: (x, y) -> (y, w - 1 - x) => (0,0)->(0,3), (3,0)->(0,0)
    expect(session.rotateCanvas90('ccw', { register: true })).toBe(true);
    expect(session.getState().canvasSize).toEqual({ width: 2, height: 4 });
    expect(session.readPixelSync(layerId, 0, 3)).toEqual([255, 0, 0, 255]);
    expect(session.readPixelSync(layerId, 0, 0)).toEqual([0, 0, 255, 255]);
  });

  it('atomically resizes canvas with anchor origins and supports undo/redo', () => {
    const session = new ProjectSession();
    session.initNewProject({ width: 4, height: 4 }, { sledgeVersion: '1.0.0' });
    const layerId = session.getState().layers[0].id;
    const buf = new Uint8ClampedArray(4 * 4 * 4);
    setPixel(buf, 4, 1, 1, [10, 20, 30, 255]);
    session.replaceLayerPixels(layerId, buf, { register: false });
    session.clearHistory();

    expect(session.resizeCanvas({ width: 6, height: 6 }, { x: 0, y: 0 }, { x: 2, y: 1 }, { register: true })).toBe(true);
    expect(session.getState().canvasSize).toEqual({ width: 6, height: 6 });
    expect(session.readPixelSync(layerId, 3, 2)).toEqual([10, 20, 30, 255]);
    expect(session.readPixelSync(layerId, 1, 1)).toEqual([0, 0, 0, 0]);

    session.undo();
    expect(session.getState().canvasSize).toEqual({ width: 4, height: 4 });
    expect(session.readPixelSync(layerId, 1, 1)).toEqual([10, 20, 30, 255]);
  });

  it('commits non-rectangular L-shaped FloatingMove atomically with selection and restores on undo', () => {
    const session = new ProjectSession();
    session.initNewProject({ width: 5, height: 5 }, { sledgeVersion: '1.0.0' });
    const layerId = session.getState().layers[0].id;

    // 2x2 block at (0..1, 0..1) with distinct colors:
    // (0,0)=R, (1,0)=G, (0,1)=B, (1,1)=Y (unselected corner inside bbox!)
    const buf = new Uint8ClampedArray(5 * 5 * 4);
    setPixel(buf, 5, 0, 0, [255, 0, 0, 255]);
    setPixel(buf, 5, 1, 0, [0, 255, 0, 255]);
    setPixel(buf, 5, 0, 1, [0, 0, 255, 255]);
    setPixel(buf, 5, 1, 1, [255, 255, 0, 255]);
    session.replaceLayerPixels(layerId, buf, { register: false });

    // L-shaped mask selecting (0,0), (1,0), (0,1) — NOT (1,1)!
    const mask01 = new Uint8Array(5 * 5);
    mask01[0 * 5 + 0] = 1;
    mask01[0 * 5 + 1] = 1;
    mask01[1 * 5 + 0] = 1;
    session.setSelectionMask(mask01, { register: false });
    session.clearHistory();

    // Extract floating 2x2 masked pixels
    const floating = new Uint8ClampedArray(2 * 2 * 4);
    setPixel(floating, 2, 0, 0, [255, 0, 0, 255]);
    setPixel(floating, 2, 1, 0, [0, 255, 0, 255]);
    setPixel(floating, 2, 0, 1, [0, 0, 255, 255]);
    // (1,1) in floating is transparent [0,0,0,0]

    expect(
      session.beginFloatingMove({
        targetLayerId: layerId,
        liftedMask01: mask01,
        liftBounds: { x: 0, y: 0, width: 2, height: 2 },
        floatingPixels: floating,
        floatingSize: { width: 2, height: 2 },
        origin: { x: 0, y: 0 },
        offset: { x: 0, y: 0 },
      })
    ).toBe(true);

    session.updateFloatingMoveOffset({ x: 2, y: 2 });

    const shiftedMask = new Uint8Array(5 * 5);
    shiftedMask[2 * 5 + 2] = 1;
    shiftedMask[2 * 5 + 3] = 1;
    shiftedMask[3 * 5 + 2] = 1;
    expect(session.commitFloatingMove(shiftedMask)).toBe(true);

    // Unselected (1,1) MUST remain untouched!
    expect(session.readPixelSync(layerId, 1, 1)).toEqual([255, 255, 0, 255]);
    // Lifted L-pixels cleared at origin
    expect(session.readPixelSync(layerId, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(session.readPixelSync(layerId, 1, 0)).toEqual([0, 0, 0, 0]);
    expect(session.readPixelSync(layerId, 0, 1)).toEqual([0, 0, 0, 0]);
    // Moved L-pixels landed at +2,+2
    expect(session.readPixelSync(layerId, 2, 2)).toEqual([255, 0, 0, 255]);
    expect(session.readPixelSync(layerId, 3, 2)).toEqual([0, 255, 0, 255]);
    expect(session.readPixelSync(layerId, 2, 3)).toEqual([0, 0, 255, 255]);
    // Shifted selection committed in the same revision
    expect(session.getSelectionMask01()?.[2 * 5 + 2]).toBe(1);
    expect(session.getSelectionMask01()?.[0]).toBe(0);

    // Single Undo restores BOTH pixels and original selection
    expect(session.undo()).toBe(true);
    expect(session.readPixelSync(layerId, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(session.readPixelSync(layerId, 2, 2)).toEqual([0, 0, 0, 0]);
    expect(session.getSelectionMask01()?.[0]).toBe(1);
    expect(session.getSelectionMask01()?.[2 * 5 + 2]).toBe(0);
  });

  it('preserves Color Undo diff-only restoration on Undo and Redo', () => {
    const session = new ProjectSession();
    session.initNewProject({ width: 8, height: 8 }, { sledgeVersion: '1.0.0' });
    const paletteUpdates: Array<Array<{ palette: string; color: RGBA }>> = [];
    session.setPaletteApplier((updates) => paletteUpdates.push(updates));

    session.recordColorChange(
      'primary',
      [0, 0, 0, 255],
      [255, 0, 0, 255],
      { primary: [255, 0, 0, 255], secondary: [255, 255, 255, 255] },
      'primary',
      'color change'
    );

    expect(session.undo()).toBe(true);
    expect(paletteUpdates).toHaveLength(1);
    expect(paletteUpdates[0]).toEqual([{ palette: 'primary', color: [0, 0, 0, 255] }]);

    expect(session.redo()).toBe(true);
    expect(paletteUpdates).toHaveLength(2);
    expect(paletteUpdates[1]).toEqual([{ palette: 'primary', color: [255, 0, 0, 255] }]);
  });

  it('protects zero-copy snapshot tiles across edits, history clearing, and GC, and restores with backup', () => {
    const session = new ProjectSession();
    session.initNewProject({ width: 16, height: 16 }, { sledgeVersion: '1.0.0' });
    const layerId = session.getState().layers[0].id;

    const red = makeSolidBuffer(16, 16, [200, 10, 20, 255]);
    session.replaceLayerPixels(layerId, red, { register: true });

    const snap = session.createSnapshot({ name: 'v1' });
    const tileIdAtSnap = Array.from(session.getLayer(layerId)!.surface.tiles.values())[0];

    // Overwrite layer with green and clear entire timeline history
    const green = makeSolidBuffer(16, 16, [10, 200, 20, 255]);
    session.replaceLayerPixels(layerId, green, { register: true });
    session.clearHistory();
    session.collectGarbage();

    // Snapshot tile MUST still be reachable and alive
    expect(session.collectReachableIds().has(tileIdAtSnap)).toBe(true);

    // Restore snapshot with backup: true -> restores red AND saves green in a backup snapshot
    expect(session.restoreSnapshot(snap.id, { backup: true })).toBe(true);
    expect(session.readPixelSync(layerId, 0, 0)).toEqual([200, 10, 20, 255]);
    expect(session.getSnapshots().some((s) => s.name.startsWith('backup: '))).toBe(true);

    // Undo restores green
    expect(session.undo()).toBe(true);
    expect(session.readPixelSync(layerId, 0, 0)).toEqual([10, 200, 20, 255]);

    // Delete original snapshot and verify GC reclaims the orphaned red tile
    session.clearHistory();
    expect(session.deleteSnapshot(snap.id)).toBe(true);
    expect(session.collectReachableIds().has(tileIdAtSnap)).toBe(false);
  });

  it('roundtrips full V3 .sledge binary container including timeline, cursor, snapshots, selection, and ImagePool', async () => {
    const session = new ProjectSession();
    session.initNewProject({ width: 32, height: 32 }, { sledgeVersion: '1.2.3' });
    const l1 = session.getState().layers[0];
    const l2 = session.addLayer(0, { name: 'overlay', opacity: 0.75, blendMode: BlendMode.multiply }, { register: true });

    const red = makeSolidBuffer(32, 32, [220, 30, 40, 255]);
    const blue = makeSolidBuffer(32, 32, [30, 40, 220, 255]);
    session.replaceLayerPixels(l1.id, red, { register: true });
    session.replaceLayerPixels(l2.id, blue, { register: true });
    const snap = session.createSnapshot({ name: 'checkpoint' });

    const blobBytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
    session.insertImagePoolItem(
      {
        id: 'img-1',
        descriptionName: 'ref.png',
        base: { width: 10, height: 10 },
        transform: { x: 2, y: 3, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
        opacity: 1,
        visible: true,
      },
      blobBytes,
      'image/png',
      { register: true }
    );

    const sel = new Uint8Array(32 * 32);
    sel[5 * 32 + 7] = 1;
    session.setSelectionMask(sel, { register: true });

    // Step back 1 revision so both undo AND redo branches exist in saved timeline
    expect(session.undo()).toBe(true);
    const savedCursor = session.getCursor();
    const savedTimelineLen = session.getTimeline().length;

    const bytes = await session.exportV3Bytes({ sledgeVersion: '1.2.3' });
    const unpacked = unpackProjectV3(bytes);
    expect(unpacked.data.cursor).toBe(savedCursor);
    expect(unpacked.data.timeline).toHaveLength(savedTimelineLen);
    expect(unpacked.data.snapshots).toHaveLength(1);
    expect(unpacked.data.snapshots[0].id).toBe(snap.id);

    // Load into a brand-new ProjectSession
    const loaded = await loadSledgeProjectBytes(bytes);
    expect(loaded.sourceVersion).toBe(3);

    const restored = new ProjectSession();
    restored.loadProject(loaded);

    expect(restored.getCursor()).toBe(savedCursor);
    expect(restored.getTimeline()).toHaveLength(savedTimelineLen);
    expect(restored.readPixelSync(l1.id, 0, 0)).toEqual([220, 30, 40, 255]);
    expect(restored.readPixelSync(l2.id, 0, 0)).toEqual([30, 40, 220, 255]);
    expect(Array.from(restored.getImagePoolItemBytes('img-1')!.bytes)).toEqual(Array.from(blobBytes));
    expect(restored.getSelectionMask01()).toBeUndefined();

    // Redo restores selection mask from saved redo branch!
    expect(restored.redo()).toBe(true);
    expect(restored.getSelectionMask01()?.[5 * 32 + 7]).toBe(1);
  });

  it('imports legacy V2 .sledge files cleanly via loadSledgeProjectBytes with backward compatibility', async () => {
    // Legacy V2 stores layer buffers top-down (canvas space)
    const width = 2;
    const height = 2;
    const legacyRaw = new Uint8Array([
      // row 0 (y=0)
      200, 210, 220, 255, 100, 110, 120, 255,
      // row 1 (y=1)
      10, 20, 30, 255, 40, 50, 60, 255,
    ]);
    const legacyV2: ProjectV2 = {
      version: '0.9.0',
      projectVersion: 2,
      project: { thumbnailPath: undefined, lastSavedPath: undefined, lastSavedAt: new Date(1700000000000) },
      canvas: { size: { width, height } },
      selection: { mask: undefined },
      layers: {
        layers: [
          {
            id: 'legacy-l1',
            name: 'Legacy Layer',
            type: LayerType.Dot,
            enabled: true,
            opacity: 0.8,
            mode: BlendMode.normal,
            cutFreeze: false,
          },
        ],
        state: {
          activeLayerId: 'legacy-l1',
          selectionEnabled: false,
          selected: new Set<string>(),
          baseLayer: { colorMode: 'white' },
        },
        buffers: new Map([
          [
            'legacy-l1',
            {
              deflatedBuffer: gzipDeflate(legacyRaw),
            },
          ],
        ]),
      },
      imagePool: {
        entries: [],
        images: new Map(),
        state: { selectedEntryId: undefined, preserveAspectRatio: true },
      },
      history: { undoStack: [], redoStack: [] },
      snapshots: [],
    };

    const legacyBytes = new Uint8Array(packr.pack(legacyV2));
    const loaded = await loadSledgeProjectBytes(legacyBytes);
    expect(loaded.sourceVersion).toBe(2);

    const session = new ProjectSession();
    session.loadProject(loaded);

    expect(session.getState().canvasSize).toEqual({ width: 2, height: 2 });
    expect(session.getState().baseLayer.colorMode).toBe('white');
    expect(session.getState().layers).toHaveLength(1);
    expect(session.getState().layers[0].name).toBe('Legacy Layer');
    expect(session.getState().layers[0].opacity).toBeCloseTo(0.8, 5);
    expect(session.readPixelSync('legacy-l1', 0, 0)).toEqual([200, 210, 220, 255]);
    expect(session.readPixelSync('legacy-l1', 1, 0)).toEqual([100, 110, 120, 255]);
    expect(session.readPixelSync('legacy-l1', 0, 1)).toEqual([10, 20, 30, 255]);
    expect(session.readPixelSync('legacy-l1', 1, 1)).toEqual([40, 50, 60, 255]);
  });

  it('maintains pixel and timeline invariants across 120 deterministic sequential randomized operations + V3 roundtrips', async () => {
    const rng = mulberry32(0x51ed9e03);
    const SIZE = 272; // Crosses 256px tile boundary in both X and Y (2x2 sparse tiles)
    const session = new ProjectSession();
    session.setMaxHistoryGetter(() => 30);
    session.initNewProject({ width: SIZE, height: SIZE }, { sledgeVersion: '1.0.0' });

    const samplePoints: Array<[number, number]> = [
      [0, 0],
      [255, 0],
      [256, 0],
      [0, 256],
      [260, 260],
      [128, 128],
    ];

    const captureDigest = (s: ProjectSession) => {
      const st = s.getState();
      return {
        size: { ...st.canvasSize },
        layerIds: st.layers.map((l) => l.id),
        pixels: st.layers.map((l) => samplePoints.map(([x, y]) => s.readPixelSync(l.id, x, y))),
        cursor: s.getCursor(),
        timelineLen: s.getTimeline().length,
        snapCount: s.getSnapshots().length,
      };
    };

    for (let step = 0; step < 120; step++) {
      const op = rng();
      const state = session.getState();
      const layer = state.layers[Math.floor(rng() * state.layers.length)];

      if (op < 0.22) {
        // Paint a sparse block crossing tile boundaries
        const buf = new Uint8ClampedArray(session.exportLayerRgbaSync(layer.id));
        const px = Math.floor(rng() * (SIZE - 20));
        const py = Math.floor(rng() * (SIZE - 20));
        const color: RGBA = [Math.floor(rng() * 256), Math.floor(rng() * 256), Math.floor(rng() * 256), 255];
        for (let dy = 0; dy < 16; dy++) {
          for (let dx = 0; dx < 16; dx++) {
            setPixel(buf, SIZE, px + dx, py + dy, color);
          }
        }
        session.replaceLayerPixels(layer.id, buf, { register: true });
      } else if (op < 0.34 && state.layers.length < 5) {
        // Zero-copy duplicate or add empty layer
        if (rng() < 0.5) {
          session.addLayer(0, { name: `dup-${step}` }, { initSurface: layer.surface, register: true });
        } else {
          session.addLayer(0, { name: `new-${step}` }, { register: true });
        }
      } else if (op < 0.42 && state.layers.length > 1) {
        session.removeLayer(layer.id, { register: true });
      } else if (op < 0.5) {
        session.setLayerProps(layer.id, { opacity: Math.round(rng() * 10) / 10, visible: rng() > 0.2 }, { register: true });
      } else if (op < 0.58) {
        session.applyEffect(layer.id, 'invert', { kind: 'invert' }, { register: true });
      } else if (op < 0.66 && state.layers.length >= 2) {
        session.mergeToBelowLayer(state.layers[0].id, state.layers[1].id, { register: true });
      } else if (op < 0.74) {
        // Selection + FloatingMove (commit or cancel)
        const mask = new Uint8Array(SIZE * SIZE);
        for (let y = 250; y < 262; y++) {
          for (let x = 250; x < 262; x++) {
            mask[y * SIZE + x] = 1;
          }
        }
        session.setSelectionMask(mask, { register: true });
        const floatPix = makeSolidBuffer(12, 12, [99, 88, 77, 255]);
        session.beginFloatingMove({
          targetLayerId: layer.id,
          liftedMask01: mask,
          liftBounds: { x: 250, y: 250, width: 12, height: 12 },
          floatingPixels: floatPix,
          floatingSize: { width: 12, height: 12 },
          origin: { x: 250, y: 250 },
          offset: { x: -4, y: -4 },
        });
        if (rng() < 0.7) {
          session.commitFloatingMove(null);
        } else {
          session.cancelStage();
        }
      } else if (op < 0.8) {
        if (session.getSnapshots().length < 3) {
          session.createSnapshot({ name: `snap-${step}` });
        } else {
          const snaps = session.getSnapshots();
          const target = snaps[Math.floor(rng() * snaps.length)];
          if (rng() < 0.5) session.restoreSnapshot(target.id, { backup: false });
          else session.deleteSnapshot(target.id);
        }
      } else if (op < 0.9) {
        session.undo();
      } else {
        session.redo();
      }

      // Every step: verify cursor bounds and readable composite
      expect(session.getCursor()).toBeGreaterThanOrEqual(0);
      expect(session.getCursor()).toBeLessThan(session.getTimeline().length);
      expect(session.getState().layers.length).toBeGreaterThanOrEqual(1);

      // Every 30 steps: full V3 .sledge save -> load -> bit-for-bit parity check
      if (step % 30 === 29) {
        const beforeDigest = captureDigest(session);
        const compositeBefore = session.renderCompositeRgbaSync({ includeBaseLayer: true });
        const bytes = await session.exportV3Bytes({ sledgeVersion: '1.0.0' });
        const loaded = await loadSledgeProjectBytes(bytes);

        const reloaded = new ProjectSession();
        reloaded.setMaxHistoryGetter(() => 30);
        reloaded.loadProject(loaded);

        expect(captureDigest(reloaded)).toEqual(beforeDigest);
        const compositeAfter = reloaded.renderCompositeRgbaSync({ includeBaseLayer: true });
        for (const [x, y] of samplePoints) {
          expect(getPixel(compositeAfter, SIZE, x, y)).toEqual(getPixel(compositeBefore, SIZE, x, y));
        }

        // Verify undo/redo walk on reloaded session matches original
        if (reloaded.canUndo()) {
          expect(reloaded.undo()).toBe(true);
          expect(reloaded.redo()).toBe(true);
          expect(captureDigest(reloaded)).toEqual(beforeDigest);
        }
      }
    }

    // Final GC must keep all reachable tiles readable
    vi.restoreAllMocks();
    session.collectGarbage();
    for (const l of session.getState().layers) {
      const full = session.exportLayerRgbaSync(l.id);
      expect(full.byteLength).toBe(SIZE * SIZE * 4);
    }
  });

  it('jumps directly to any timeline revision while replaying palette changes accurately', () => {
    const session = new ProjectSession();
    session.initNewProject({ width: 16, height: 16 }, { sledgeVersion: '1.0.0' });
    const l1 = session.getState().layers[0];

    const appliedColors: RGBA[] = [];
    let currentPrimary: RGBA = [0, 0, 0, 255];
    session.setPaletteApplier((updates) => {
      for (const u of updates) {
        if (u.palette === 'primary') {
          currentPrimary = u.color;
          appliedColors.push(u.color);
        }
      }
    });

    session.setLayerProps(l1.id, { opacity: 0.8 }); // rev 1
    session.recordColorChange('primary', [0, 0, 0, 255], [255, 0, 0, 255], { primary: [255, 0, 0, 255] }, 'primary', 'color1'); // rev 2
    currentPrimary = [255, 0, 0, 255];
    session.setLayerProps(l1.id, { opacity: 0.4 }); // rev 3
    session.recordColorChange('primary', [255, 0, 0, 255], [0, 0, 255, 255], { primary: [0, 0, 255, 255] }, 'primary', 'color2'); // rev 4
    currentPrimary = [0, 0, 255, 255];

    expect(session.getCursor()).toBe(4);
    expect(session.jumpToRevision(4)).toBe(false);
    expect(session.jumpToRevision(-1)).toBe(false);
    expect(session.jumpToRevision(99)).toBe(false);

    // Jump directly back to rev 0 (initial)
    expect(session.jumpToRevision(0)).toBe(true);
    expect(session.getCursor()).toBe(0);
    expect(session.getLayer(l1.id)?.opacity).toBe(1);
    expect(currentPrimary).toEqual([0, 0, 0, 255]);

    // Jump directly forward to rev 3
    expect(session.jumpToRevision(3)).toBe(true);
    expect(session.getCursor()).toBe(3);
    expect(session.getLayer(l1.id)?.opacity).toBe(0.4);
    expect(currentPrimary).toEqual([255, 0, 0, 255]);

    // Jump to rev 4
    expect(session.jumpToRevision(4)).toBe(true);
    expect(currentPrimary).toEqual([0, 0, 255, 255]);
    expect(appliedColors.length).toBeGreaterThanOrEqual(3);
  });

  it('supports ephemeral layer-property preview with zero history commits until committed or cancelled', () => {
    const session = new ProjectSession();
    session.initNewProject({ width: 16, height: 16 }, { sledgeVersion: '1.0.0' });
    const l1 = session.getState().layers[0];
    const events: string[] = [];
    session.subscribe((ev) => events.push(ev.kind));

    expect(session.setLayerPropsPreview(l1.id, { opacity: 0.5 })).toBe(true);
    expect(session.setLayerPropsPreview(l1.id, { opacity: 0.25 })).toBe(true);
    expect(session.hasLayerPropsPreview()).toBe(true);
    expect(session.getLayer(l1.id)?.opacity).toBe(0.25);
    expect(session.getCommittedState().layers[0].opacity).toBe(1);
    expect(session.getTimeline()).toHaveLength(1);
    expect(events).toEqual(['preview', 'preview']);

    // Cancel discards preview cleanly
    expect(session.cancelLayerPropsPreview()).toBe(true);
    expect(session.hasLayerPropsPreview()).toBe(false);
    expect(session.getLayer(l1.id)?.opacity).toBe(1);
    expect(session.getTimeline()).toHaveLength(1);

    // Preview -> commit produces exactly 1 undoable revision
    expect(session.setLayerPropsPreview(l1.id, { opacity: 0.3 })).toBe(true);
    expect(session.commitLayerPropsPreview('opacity change')).toBe(true);
    expect(session.hasLayerPropsPreview()).toBe(false);
    expect(session.getTimeline()).toHaveLength(2);
    expect(session.getLayer(l1.id)?.opacity).toBe(0.3);

    expect(session.undo()).toBe(true);
    expect(session.getLayer(l1.id)?.opacity).toBe(1);
  });

  it('preserves untouched tile IDs via dirty-tile COW on diff replace, selection delete, and floating commit', () => {
    const session = new ProjectSession();
    session.initNewProject({ width: 512, height: 512 }, { sledgeVersion: '1.0.0' });
    const l1 = session.getState().layers[0];

    const buf = new Uint8ClampedArray(512 * 512 * 4);
    setPixel(buf, 512, 10, 10, [255, 0, 0, 255]); // tile 0,0
    setPixel(buf, 512, 300, 300, [0, 255, 0, 255]); // tile 1,1
    session.replaceLayerPixels(l1.id, buf, { register: true });

    const origTile11 = session.getLayer(l1.id)!.surface.tiles.get('1,1');
    expect(origTile11).toBeDefined();

    // 1. Diff replace touching only tile (0,0) keeps tile (1,1) shared
    const before = new Uint8Array(buf);
    const after = new Uint8ClampedArray(buf);
    setPixel(after, 512, 20, 20, [0, 0, 255, 255]);
    session.replaceLayerPixels(l1.id, after, { register: true, beforeRgba: before });
    expect(session.getLayer(l1.id)!.surface.tiles.get('1,1')).toBe(origTile11);
    expect(session.readPixelSync(l1.id, 20, 20)).toEqual([0, 0, 255, 255]);

    // 2. deleteSelectedPixels touching only tile (0,0) keeps tile (1,1) shared
    const mask = new Uint8Array(512 * 512);
    mask[20 * 512 + 20] = 1;
    session.deleteSelectedPixels(l1.id, mask, { register: true, returnBuffer: false });
    expect(session.getLayer(l1.id)!.surface.tiles.get('1,1')).toBe(origTile11);
    expect(session.readPixelSync(l1.id, 20, 20)).toEqual([0, 0, 0, 0]);
    expect(session.readPixelSync(l1.id, 300, 300)).toEqual([0, 255, 0, 255]);

    // 3. FloatingMove inside tile (0,0) keeps tile (1,1) shared
    const liftMask = new Uint8Array(512 * 512);
    liftMask[10 * 512 + 10] = 1;
    const floatPx = new Uint8Array([255, 0, 0, 255]);
    session.beginFloatingMove({
      targetLayerId: l1.id,
      liftedMask01: liftMask,
      liftBounds: { x: 10, y: 10, width: 1, height: 1 },
      floatingPixels: floatPx,
      floatingSize: { width: 1, height: 1 },
      origin: { x: 10, y: 10 },
      offset: { x: 5, y: 5 },
    });
    expect(session.commitFloatingMove(null)).toBe(true);
    expect(session.getLayer(l1.id)!.surface.tiles.get('1,1')).toBe(origTile11);
    expect(session.readPixelSync(l1.id, 10, 10)).toEqual([0, 0, 0, 0]);
    expect(session.readPixelSync(l1.id, 15, 15)).toEqual([255, 0, 0, 255]);
  });
});

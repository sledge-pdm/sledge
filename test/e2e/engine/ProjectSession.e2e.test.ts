import { BlendMode, loadSledgeProjectBytes, RGBA } from '@sledge-pdm/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projectSession } from '~/engine';
import { IMAGE_POOL_TRANSFER_300ES } from '~/features/image_pool/shader';
import { disposeFrascoRenderer, frascoRenderer, initFrascoRenderer } from '~/webgl/FrascoRenderer';
import { buildLayer } from '../features/history/helpers';

function pixelAt(buf: Uint8ClampedArray | Uint8Array, width: number, x: number, y: number): RGBA {
  const off = (y * width + x) * 4;
  return [buf[off + 0], buf[off + 1], buf[off + 2], buf[off + 3]];
}

function fillRect(buf: Uint8ClampedArray, width: number, x0: number, y0: number, w: number, h: number, rgba: RGBA): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const off = (y * width + x) * 4;
      buf[off + 0] = rgba[0];
      buf[off + 1] = rgba[1];
      buf[off + 2] = rgba[2];
      buf[off + 3] = rgba[3];
    }
  }
}

function reachableTileIds(): Set<string> {
  const out = new Set<string>();
  for (const id of projectSession.collectReachableIds()) {
    if (!id.startsWith('blob:')) out.add(id);
  }
  return out;
}

describe('ProjectSession + WebGL2 TileFrascoEngine (e2e)', () => {
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    canvas = document.createElement('canvas');
    document.body.appendChild(canvas);
    projectSession.initNewProject({ width: 512, height: 512 }, { sledgeVersion: '1.0.0' });
    initFrascoRenderer(canvas, { width: 512, height: 512 });
  });

  afterEach(() => {
    projectSession.cancelStage();
    disposeFrascoRenderer();
    canvas.remove();
    document.body.innerHTML = '';
  });

  it('paints multi-tile GPU strokes, clips to selection, cancels cleanly, and passes tile store invariant audits', () => {
    const engine = frascoRenderer!.getEngine();
    const layerId = projectSession.getState().layers[0].id;

    // 1. Diagonal stroke crossing all 4 tiles of 512x512 (2x2 tiles)
    expect(projectSession.beginStroke(layerId, { shape: 'circle', color: [255, 20, 40, 255], size: 6, opacity: 1 })).toBe(true);
    projectSession.stampStrokeSegment({ x: 20, y: 20 }, { x: 490, y: 490 });
    projectSession.stampStrokeSegment({ x: 490, y: 20 }, { x: 20, y: 490 });
    frascoRenderer!.render();
    expect(projectSession.commitStroke('pen')).toBe(true);
    frascoRenderer!.render();

    // All 4 tiles should contain painted pixels
    expect(projectSession.getLayer(layerId)!.surface.tiles.size).toBe(4);
    expect(projectSession.readPixelSync(layerId, 20, 20)).toEqual([255, 20, 40, 255]);
    expect(projectSession.readPixelSync(layerId, 490, 490)).toEqual([255, 20, 40, 255]);
    expect(projectSession.readPixelSync(layerId, 490, 20)).toEqual([255, 20, 40, 255]);
    expect(projectSession.readPixelSync(layerId, 20, 490)).toEqual([255, 20, 40, 255]);
    expect(engine.tileStore.auditInvariants(reachableTileIds())).toEqual([]);

    // 2. Selection-clipped stroke only affects selected region
    const sel = new Uint8Array(512 * 512);
    for (let y = 100; y < 120; y++) {
      for (let x = 100; x < 120; x++) {
        sel[y * 512 + x] = 1;
      }
    }
    projectSession.setSelectionMask(sel, { register: true });

    expect(projectSession.beginStroke(layerId, { shape: 'square', color: [0, 255, 0, 255], size: 20, opacity: 1 })).toBe(true);
    projectSession.stampStrokeSegment({ x: 90, y: 110 }, { x: 140, y: 110 });
    expect(projectSession.commitStroke('pen')).toBe(true);

    // Inside selection -> green; outside selection -> still transparent
    expect(projectSession.readPixelSync(layerId, 110, 110)).toEqual([0, 255, 0, 255]);
    expect(projectSession.readPixelSync(layerId, 130, 110)).toEqual([0, 0, 0, 0]);

    // 3. Zero-side-effect stroke cancel leaves pixels & history untouched
    const cursorBeforeCancel = projectSession.getCursor();
    expect(projectSession.beginStroke(layerId, { shape: 'circle', color: [0, 0, 255, 255], size: 12, opacity: 1 }, null)).toBe(true);
    projectSession.stampStrokeSegment({ x: 300, y: 10 }, { x: 320, y: 10 });
    frascoRenderer!.render();
    expect(projectSession.cancelStage()).toBe(true);
    expect(projectSession.getCursor()).toBe(cursorBeforeCancel);
    expect(projectSession.readPixelSync(layerId, 310, 10)).toEqual([0, 0, 0, 0]);

    // 4. Undo all the way back to blank
    expect(projectSession.undo()).toBe(true); // undo clipped stroke
    expect(projectSession.undo()).toBe(true); // undo selection
    expect(projectSession.undo()).toBe(true); // undo X stroke
    expect(projectSession.readPixelSync(layerId, 20, 20)).toEqual([0, 0, 0, 0]);
    expect(engine.tileStore.auditInvariants(reachableTileIds())).toEqual([]);
    expect(engine.getGL().getError()).toBe(engine.getGL().NO_ERROR);
  });

  it('composites semi-transparent pixels over transparent backdrop on GPU without darkening', () => {
    projectSession.resetWithLayers([buildLayer('a')], { width: 8, height: 8 });
    const seed = new Uint8ClampedArray(8 * 8 * 4);
    fillRect(seed, 8, 0, 0, 8, 8, [255, 0, 0, 128]);
    projectSession.replaceLayerPixels('a', seed, { register: false });

    frascoRenderer!.setIncludeBaseLayer(false);
    frascoRenderer!.render();
    const composite = frascoRenderer!.readPixelsTopDown();
    const px = pixelAt(composite, 8, 4, 4);

    expect(px[0]).toBeGreaterThanOrEqual(252);
    expect(px[1]).toBe(0);
    expect(px[2]).toBe(0);
    expect(px[3]).toBeGreaterThanOrEqual(127);
    expect(px[3]).toBeLessThanOrEqual(129);
  });

  it('runs GPU FloatingMove, GPU effects, atomic rotateCanvas90, and GPU ImagePool transfer in top-down space', () => {
    const engine = frascoRenderer!.getEngine();
    projectSession.resetWithLayers([buildLayer('a')], { width: 16, height: 8 });

    // Put a 2x2 red square at top-left (1,1)..(2,2)
    const buf = new Uint8ClampedArray(16 * 8 * 4);
    fillRect(buf, 16, 1, 1, 2, 2, [255, 0, 0, 255]);
    projectSession.replaceLayerPixels('a', buf, { register: false });
    projectSession.clearHistory();

    // GPU invert effect: red (255,0,0,255) -> cyan (0,255,255,255); transparent pixel keeps alpha = 0
    expect(projectSession.applyEffect('a', 'invert', { kind: 'invert' }, { register: true })).toBe(true);
    expect(projectSession.readPixelSync('a', 1, 1)).toEqual([0, 255, 255, 255]);
    expect(projectSession.readPixelSync('a', 10, 6)?.[3]).toBe(0);

    // Atomic GPU rotateCanvas90 CW: 16x8 -> 8x16; (1,1) -> (8 - 1 - 1, 1) = (6, 1)
    expect(projectSession.rotateCanvas90('cw', { register: true })).toBe(true);
    expect(projectSession.getState().canvasSize).toEqual({ width: 8, height: 16 });
    expect(projectSession.readPixelSync('a', 6, 1)).toEqual([0, 255, 255, 255]);
    expect(projectSession.readPixelSync('a', 5, 1)).toEqual([0, 255, 255, 255]);

    // GPU ImagePool custom shader transfer in top-down coordinates (no vertical flip!)
    const patch = new Uint8Array([0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255]); // 2x2 green
    expect(
      projectSession.transferImagePoolPatchToLayer({
        entryId: 'img-e2e',
        layerId: 'a',
        removeAfter: false,
        shaderKey: 'imagePool:transfer',
        fragmentSrc: IMAGE_POOL_TRANSFER_300ES,
        uniforms: {
          u_canvas_size: [8, 16],
          u_patch_size: [2, 2],
          u_offset: [1, 12],
          u_scale: [1, 1],
          u_rotate: 0,
          u_flip: [0, 0],
        },
        patchPixels: patch,
        patchSize: { width: 2, height: 2 },
      })
    ).toBe(true);
    // Must land at top-down (1,12), NOT vertically flipped at (1, 2)!
    expect(projectSession.readPixelSync('a', 1, 12)).toEqual([0, 255, 0, 255]);
    expect(projectSession.readPixelSync('a', 1, 2)?.[3]).toBe(0);

    expect(engine.tileStore.auditInvariants(reachableTileIds())).toEqual([]);
    expect(engine.getGL().getError()).toBe(engine.getGL().NO_ERROR);
  });

  it('survives sparse multi-tile save -> reload -> edit untouched tile -> undo/redo without tile aliasing or duplication', async () => {
    const engine = frascoRenderer!.getEngine();
    const l0 = buildLayer('base');
    const l1 = { ...buildLayer('sparse'), mode: BlendMode.normal };
    projectSession.resetWithLayers([l1, l0], { width: 512, height: 512 });

    // Seed base layer with 4 distinct colors across all 4 tiles (2x2 grid)
    const basePixels = new Uint8ClampedArray(512 * 512 * 4);
    fillRect(basePixels, 512, 10, 10, 20, 20, [255, 0, 0, 255]); // tile (0,0) = Red
    fillRect(basePixels, 512, 270, 10, 20, 20, [0, 255, 0, 255]); // tile (1,0) = Green
    fillRect(basePixels, 512, 10, 270, 20, 20, [0, 0, 255, 255]); // tile (0,1) = Blue
    fillRect(basePixels, 512, 270, 270, 20, 20, [255, 255, 0, 255]); // tile (1,1) = Yellow
    projectSession.replaceLayerPixels('base', basePixels, { register: true });

    // Seed sparse layer ONLY in tile (0,0) — leaving (1,0), (0,1), (1,1) untouched!
    expect(projectSession.beginStroke('sparse', { shape: 'square', color: [200, 0, 200, 255], size: 10, opacity: 1 })).toBe(true);
    projectSession.stampStrokePoint({ x: 50, y: 50 });
    expect(projectSession.commitStroke('pen')).toBe(true);
    frascoRenderer!.render();

    // Save V3 .sledge
    const savedBytes = await projectSession.exportV3Bytes({ sledgeVersion: '1.0.0' });
    const loaded = await loadSledgeProjectBytes(savedBytes);

    // Reload into the SAME live WebGL2 engine (replaying the exact Playground Open->Paint->Undo stress scenario!)
    projectSession.loadProject(loaded);
    frascoRenderer!.render();

    // Verify all 4 base tiles and sparse tile (0,0) loaded cleanly (including top-right tile (1,0)!)
    expect(projectSession.readPixelSync('base', 15, 15)).toEqual([255, 0, 0, 255]);
    expect(projectSession.readPixelSync('base', 275, 15)).toEqual([0, 255, 0, 255]);
    expect(projectSession.readPixelSync('base', 15, 275)).toEqual([0, 0, 255, 255]);
    expect(projectSession.readPixelSync('base', 275, 275)).toEqual([255, 255, 0, 255]);
    expect(projectSession.readPixelSync('sparse', 50, 50)).toEqual([200, 0, 200, 255]);
    expect(projectSession.readPixelSync('sparse', 300, 300)).toEqual([0, 0, 0, 0]);

    // Paint on previously UNTOUCHED sparse tile (1,1) and across tile boundaries
    expect(projectSession.beginStroke('sparse', { shape: 'square', color: [0, 200, 200, 255], size: 12, opacity: 1 })).toBe(true);
    projectSession.stampStrokeSegment({ x: 300, y: 300 }, { x: 300, y: 100 });
    expect(projectSession.commitStroke('pen')).toBe(true);
    frascoRenderer!.render();

    // Verify NO tile aliasing/duplication occurred on base OR sparse layers!
    expect(projectSession.readPixelSync('sparse', 300, 300)).toEqual([0, 200, 200, 255]);
    expect(projectSession.readPixelSync('sparse', 300, 100)).toEqual([0, 200, 200, 255]);
    expect(projectSession.readPixelSync('sparse', 50, 50)).toEqual([200, 0, 200, 255]);
    expect(projectSession.readPixelSync('sparse', 50, 300)).toEqual([0, 0, 0, 0]);
    expect(projectSession.readPixelSync('base', 15, 15)).toEqual([255, 0, 0, 255]);
    expect(projectSession.readPixelSync('base', 275, 15)).toEqual([0, 255, 0, 255]);
    expect(projectSession.readPixelSync('base', 15, 275)).toEqual([0, 0, 255, 255]);
    expect(projectSession.readPixelSync('base', 275, 275)).toEqual([255, 255, 0, 255]);

    // Undo post-reload stroke AND pre-reload stroke, then Redo all the way back!
    expect(projectSession.undo()).toBe(true);
    frascoRenderer!.render();
    expect(projectSession.readPixelSync('sparse', 300, 300)).toEqual([0, 0, 0, 0]);
    expect(projectSession.readPixelSync('sparse', 50, 50)).toEqual([200, 0, 200, 255]);

    expect(projectSession.undo()).toBe(true);
    frascoRenderer!.render();
    expect(projectSession.readPixelSync('sparse', 50, 50)).toEqual([0, 0, 0, 0]);
    expect(projectSession.readPixelSync('base', 275, 15)).toEqual([0, 255, 0, 255]);

    expect(projectSession.redo()).toBe(true);
    expect(projectSession.redo()).toBe(true);
    frascoRenderer!.render();
    expect(projectSession.readPixelSync('sparse', 300, 300)).toEqual([0, 200, 200, 255]);
    expect(projectSession.readPixelSync('sparse', 50, 50)).toEqual([200, 0, 200, 255]);

    expect(engine.tileStore.auditInvariants(reachableTileIds())).toEqual([]);
    expect(engine.getGL().getError()).toBe(engine.getGL().NO_ERROR);
  });

  it('recovers multi-tile pixel data seamlessly across WebGL context lost and restored', async () => {
    const engine = frascoRenderer!.getEngine();
    const gl = engine.getGL();
    const ext = gl.getExtension('WEBGL_lose_context');
    if (!ext) return;

    const layerId = projectSession.getState().layers[0].id;
    expect(projectSession.beginStroke(layerId, { shape: 'square', color: [255, 120, 40, 255], size: 14, opacity: 1 })).toBe(true);
    projectSession.stampStrokeSegment({ x: 40, y: 40 }, { x: 420, y: 420 });
    expect(projectSession.commitStroke('pen')).toBe(true);
    frascoRenderer!.render();

    // Ensure background PBO readbacks have populated Warm CPU compressed copies
    await projectSession.tileBacking.waitAllWarm();
    const beforeP1 = projectSession.readPixelSync(layerId, 40, 40);
    const beforeP2 = projectSession.readPixelSync(layerId, 420, 420);
    expect(beforeP1).toEqual([255, 120, 40, 255]);
    expect(beforeP2).toEqual([255, 120, 40, 255]);

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('webglcontextrestored timeout')), 5000);
      const onLost = () => {
        setTimeout(() => ext.restoreContext(), 10);
      };
      const onRestored = () => {
        clearTimeout(timer);
        canvas.removeEventListener('webglcontextlost', onLost);
        canvas.removeEventListener('webglcontextrestored', onRestored);
        resolve();
      };
      canvas.addEventListener('webglcontextlost', onLost);
      canvas.addEventListener('webglcontextrestored', onRestored);
      ext.loseContext();
    });

    frascoRenderer!.render();
    expect(projectSession.readPixelSync(layerId, 40, 40)).toEqual(beforeP1);
    expect(projectSession.readPixelSync(layerId, 420, 420)).toEqual(beforeP2);
    expect(engine.tileStore.auditInvariants(reachableTileIds())).toEqual([]);
    expect(engine.getGL().getError()).toBe(engine.getGL().NO_ERROR);
  });

  it('commits GPU FloatingMove via dirty-tile COW while structurally sharing untouched tiles and preserving detach/reattach parity', () => {
    const engine = frascoRenderer!.getEngine();
    const layerId = projectSession.getState().layers[0].id;
    const seed = new Uint8ClampedArray(512 * 512 * 4);
    fillRect(seed, 512, 10, 10, 20, 20, [255, 40, 40, 255]); // tile 0,0
    fillRect(seed, 512, 300, 300, 20, 20, [40, 220, 80, 255]); // tile 1,1
    projectSession.replaceLayerPixels(layerId, seed, { register: true });

    const origTile11 = projectSession.getLayer(layerId)!.surface.tiles.get('1,1');
    expect(origTile11).toBeDefined();

    const liftMask = new Uint8Array(512 * 512);
    const floatPx = new Uint8Array(20 * 20 * 4);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) {
        liftMask[(10 + y) * 512 + (10 + x)] = 1;
        floatPx.set([255, 40, 40, 255], (y * 20 + x) * 4);
      }
    }

    projectSession.beginFloatingMove({
      targetLayerId: layerId,
      liftedMask01: liftMask,
      liftBounds: { x: 10, y: 10, width: 20, height: 20 },
      floatingPixels: floatPx,
      floatingSize: { width: 20, height: 20 },
      origin: { x: 10, y: 10 },
      offset: { x: 40, y: 30 },
    });
    expect(projectSession.commitFloatingMove(null)).toBe(true);

    // Untouched tile (1,1) stays structurally shared
    expect(projectSession.getLayer(layerId)!.surface.tiles.get('1,1')).toBe(origTile11);
    expect(projectSession.readPixelSync(layerId, 15, 15)).toEqual([0, 0, 0, 0]);
    expect(projectSession.readPixelSync(layerId, 55, 45)).toEqual([255, 40, 40, 255]);
    expect(projectSession.readPixelSync(layerId, 305, 305)).toEqual([40, 220, 80, 255]);
    expect(engine.tileStore.auditInvariants(reachableTileIds())).toEqual([]);

    // Detach and reattach engine must lose zero pixels even without duplicate cpuTiles retention
    disposeFrascoRenderer();
    initFrascoRenderer(canvas, { width: 512, height: 512 });
    frascoRenderer!.render();
    expect(projectSession.readPixelSync(layerId, 55, 45)).toEqual([255, 40, 40, 255]);
    expect(projectSession.readPixelSync(layerId, 305, 305)).toEqual([40, 220, 80, 255]);
  });
});

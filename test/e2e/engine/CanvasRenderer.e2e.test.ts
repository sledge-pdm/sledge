import { BlendMode, decodeProjectBytes, FloatingMove, Stroke, type RGBA } from '@sledge-pdm/engine';
import { applyEffectWebGL, transferImageWebGL } from '@sledge-pdm/engine/webgl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearAllRenderOverlays, project, setActiveStroke } from '~/engine';
import { canvasRenderer, disposeCanvasRenderer, getWebGLContext, initCanvasRenderer } from '~/webgl/CanvasRenderer';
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

describe('CanvasRenderer + ProjectSession (e2e)', () => {
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    clearAllRenderOverlays();
    canvas = document.createElement('canvas');
    document.body.appendChild(canvas);
    project.io.initNew({ width: 512, height: 512 }, { sledgeVersion: '1.0.0' });
    initCanvasRenderer(canvas, { width: 512, height: 512 });
  });

  afterEach(() => {
    clearAllRenderOverlays();
    disposeCanvasRenderer();
    canvas.remove();
    document.body.innerHTML = '';
  });

  it('renders multi-tile Stroke overlays, commits patches, clips to selection, and undoes cleanly', () => {
    const layer = project.layers.list[0];
    const stroke = new Stroke({
      layerId: layer.id,
      canvasSize: project.canvas.size,
      style: { shape: 'circle', color: [255, 20, 40, 255], size: 6, opacity: 1 },
    });
    setActiveStroke(stroke);
    stroke.stampSegment({ x: 20, y: 20 }, { x: 490, y: 490 });
    stroke.stampSegment({ x: 490, y: 20 }, { x: 20, y: 490 });
    canvasRenderer!.render();
    project.layers.applyPatch(stroke.createPatch(project.tiles, layer.surface), { register: true, label: 'pen', actionKind: 'stroke' });
    setActiveStroke(null);
    canvasRenderer!.render();

    expect(project.layers.get(layer.id)!.surface.tiles.size).toBe(4);
    expect(project.layers.readPixel(layer.id, 20, 20)).toEqual([255, 20, 40, 255]);
    expect(project.layers.readPixel(layer.id, 490, 490)).toEqual([255, 20, 40, 255]);

    const sel = new Uint8Array(512 * 512);
    for (let y = 100; y < 120; y++) {
      for (let x = 100; x < 120; x++) {
        sel[y * 512 + x] = 1;
      }
    }
    project.selection.set(sel, { register: true });

    const clipped = new Stroke({
      layerId: layer.id,
      canvasSize: project.canvas.size,
      style: { shape: 'square', color: [0, 255, 0, 255], size: 20, opacity: 1 },
      selectionMask: project.selection.getSurface(),
    });
    clipped.stampSegment({ x: 90, y: 110 }, { x: 140, y: 110 });
    project.layers.applyPatch(clipped.createPatch(project.tiles, project.layers.get(layer.id)!.surface), {
      register: true,
      label: 'pen',
      actionKind: 'stroke',
    });

    expect(project.layers.readPixel(layer.id, 110, 110)).toEqual([0, 255, 0, 255]);
    expect(project.layers.readPixel(layer.id, 130, 110)).toEqual([0, 0, 0, 0]);

    expect(project.history.undo()).toBe(true);
    expect(project.history.undo()).toBe(true);
    expect(project.history.undo()).toBe(true);
    expect(project.layers.readPixel(layer.id, 20, 20)).toEqual([0, 0, 0, 0]);
  });

  it('composites semi-transparent pixels over transparent backdrop without darkening', () => {
    project.io.resetWithLayers([buildLayer('a')], { width: 8, height: 8 });
    const seed = new Uint8ClampedArray(8 * 8 * 4);
    fillRect(seed, 8, 0, 0, 8, 8, [255, 0, 0, 128]);
    project.layers.replaceRgba('a', seed, { register: false });

    canvasRenderer!.render();
    const composite = canvasRenderer!.getCompositor().renderToRgba(project.buildRenderScene({ includeBackground: false }));
    const px = pixelAt(composite, 8, 4, 4);

    expect(px[0]).toBeGreaterThanOrEqual(252);
    expect(px[1]).toBe(0);
    expect(px[2]).toBe(0);
    expect(px[3]).toBeGreaterThanOrEqual(127);
    expect(px[3]).toBeLessThanOrEqual(129);
  });

  it('runs applyEffectWebGL, rotate90, and transferImageWebGL in top-down space', () => {
    const gl = getWebGLContext()!;
    project.io.resetWithLayers([buildLayer('a')], { width: 16, height: 8 });

    const buf = new Uint8ClampedArray(16 * 8 * 4);
    fillRect(buf, 16, 1, 1, 2, 2, [255, 0, 0, 255]);
    project.layers.replaceRgba('a', buf, { register: false });
    project.history.clear();

    const invertPatch = applyEffectWebGL(gl, {
      layerId: 'a',
      surface: project.layers.get('a')!.surface,
      canvasSize: project.canvas.size,
      tiles: project.tiles,
      spec: { kind: 'invert' },
    });
    project.layers.applyPatch(invertPatch, { register: true, label: 'invert', actionKind: 'effect' });
    expect(project.layers.readPixel('a', 1, 1)).toEqual([0, 255, 255, 255]);

    const rotPatch = applyEffectWebGL(gl, {
      layerId: 'a',
      surface: project.layers.get('a')!.surface,
      canvasSize: project.canvas.size,
      tiles: project.tiles,
      spec: { kind: 'rotate90', direction: 'cw' },
    });
    project.canvas.rotate90('cw', { layerPatches: [rotPatch], register: true });
    expect(project.canvas.size).toEqual({ width: 8, height: 16 });
    expect(project.layers.readPixel('a', 6, 1)).toEqual([0, 255, 255, 255]);

    const greenPatch = new Uint8Array([0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255]);
    const transferPatch = transferImageWebGL(gl, {
      layerId: 'a',
      surface: project.layers.get('a')!.surface,
      canvasSize: project.canvas.size,
      tiles: project.tiles,
      transfer: {
        patchPixels: greenPatch,
        patchSize: { width: 2, height: 2 },
        offset: { x: 1, y: 12 },
        scale: { x: 1, y: 1 },
        rotationRadians: 0,
        flipX: false,
        flipY: false,
      },
    });
    project.layers.applyPatch(transferPatch, { register: true, label: 'transfer', actionKind: 'image' });
    expect(project.layers.readPixel('a', 1, 12)).toEqual([0, 255, 0, 255]);
    expect(project.layers.readPixel('a', 1, 2)?.[3]).toBe(0);
  });

  it('survives sparse multi-tile save -> reload -> edit -> undo/redo and WebGL context loss/restore', async () => {
    const l0 = buildLayer('base');
    const l1 = { ...buildLayer('sparse'), blendMode: BlendMode.normal };
    project.io.resetWithLayers([l1, l0], { width: 512, height: 512 });

    const basePixels = new Uint8ClampedArray(512 * 512 * 4);
    fillRect(basePixels, 512, 10, 10, 20, 20, [255, 0, 0, 255]);
    fillRect(basePixels, 512, 270, 270, 20, 20, [255, 255, 0, 255]);
    project.layers.replaceRgba('base', basePixels, { register: true });

    const savedBytes = await project.io.exportV3Bytes({ sledgeVersion: '1.0.0' });
    const loaded = await decodeProjectBytes(savedBytes);
    project.io.load(loaded);
    canvasRenderer!.render();

    expect(project.layers.readPixel('base', 15, 15)).toEqual([255, 0, 0, 255]);
    expect(project.layers.readPixel('base', 275, 275)).toEqual([255, 255, 0, 255]);

    const move = new FloatingMove({
      targetLayerId: 'base',
      canvasSize: project.canvas.size,
      liftedMask: null,
      liftBounds: { x: 0, y: 0, width: 0, height: 0 },
      floatingPixels: new Uint8Array([40, 220, 80, 255]),
      floatingSize: { width: 1, height: 1 },
      origin: { x: 0, y: 0 },
      offset: { x: 50, y: 50 },
    });
    project.layers.applyPatch(move.createPatch(project.tiles, project.layers.get('base')!.surface), {
      register: true,
      label: 'paste',
      actionKind: 'move',
    });
    expect(project.layers.readPixel('base', 50, 50)).toEqual([40, 220, 80, 255]);

    const gl = canvasRenderer!.getGLContext();
    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) {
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
      canvasRenderer!.render();
      expect(project.layers.readPixel('base', 15, 15)).toEqual([255, 0, 0, 255]);
      expect(project.layers.readPixel('base', 50, 50)).toEqual([40, 220, 80, 255]);
    }
  });

  it('renders 8000x8000 canvas in viewport-fixed mode without resizing backing buffer and invokes onContextRestored callback', async () => {
    project.io.initNew({ width: 8000, height: 8000 }, { sledgeVersion: '1.0.0' });
    const layer = project.layers.list[0];
    const farTile = new Uint8Array(256 * 256 * 4);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        farTile.set([20, 180, 240, 255], (y * 256 + x) * 4);
      }
    }
    project.layers.applyPatch({ kind: 'layerPatch', layerId: layer.id, tiles: new Map([['30,30', farTile]]) }, { register: false });

    let restoredCalls = 0;
    const viewport = {
      pixelWidth: 240,
      pixelHeight: 180,
      cssWidth: 240,
      cssHeight: 180,
      transform: [1, 0, 0, 1, -30 * 256 + 40, -30 * 256 + 40] as const,
      filter: 'nearest' as const,
      backdrop: {
        baseColor: [255, 255, 255, 255] as RGBA,
        checkerColor: [0, 0, 0, 16] as RGBA,
        checkerSize: 16,
      },
    };

    const renderer = initCanvasRenderer(canvas, {
      width: viewport.pixelWidth,
      height: viewport.pixelHeight,
      onContextRestored: () => {
        restoredCalls++;
        renderer.render({ viewport });
      },
    });
    const stats = renderer.render({ viewport });

    expect(canvas.width).toBe(240);
    expect(canvas.height).toBe(180);
    expect(stats?.tilesEvaluated).toBeLessThanOrEqual(4);

    const gl = renderer.getGLContext();
    const px = new Uint8Array(4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(50, canvas.height - 1 - 50, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    expect([px[0], px[1], px[2], px[3]]).toEqual([20, 180, 240, 255]);

    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) {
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
      expect(restoredCalls).toBe(1);
      expect(canvas.width).toBe(240);
      expect(canvas.height).toBe(180);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(50, canvas.height - 1 - 50, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      expect([px[0], px[1], px[2], px[3]]).toEqual([20, 180, 240, 255]);
    }

    // Loading a new project releases cached GPU atlas pages and renders the new project cleanly (R2)
    expect(renderer.getCompositor().getCacheStats().atlasPages).toBeGreaterThan(0);
    project.io.initNew({ width: 64, height: 64 }, { sledgeVersion: '1.0.0' });
    expect(renderer.getCompositor().getCacheStats().atlasPages).toBe(0);
    expect(renderer.getCompositor().getCacheStats().hotRgbaTiles).toBe(0);
    expect(renderer.getCompositor().getCacheStats().freePoolSlots).toBe(0);

    const smallLayer = project.layers.list[0];
    const smallBuf = new Uint8ClampedArray(64 * 64 * 4);
    fillRect(smallBuf, 64, 0, 0, 64, 64, [240, 60, 120, 255]);
    project.layers.replaceRgba(smallLayer.id, smallBuf, { register: false });
    const smallViewport = {
      ...viewport,
      pixelWidth: 64,
      pixelHeight: 64,
      cssWidth: 64,
      cssHeight: 64,
      transform: [1, 0, 0, 1, 0, 0] as const,
    };
    renderer.render({ viewport: smallViewport });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(16, canvas.height - 1 - 16, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    expect([px[0], px[1], px[2], px[3]]).toEqual([240, 60, 120, 255]);
    expect(gl.getError()).toBe(0);
  });
});

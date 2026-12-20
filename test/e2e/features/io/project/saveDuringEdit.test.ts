import { unpackProjectV3 } from '@sledge-pdm/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { projectSession } from '~/engine';
import { ProjectLoader } from '~/features/io/project/ProjectLoader';
import { saveProject } from '~/features/io/project/ProjectSave';
import { CURRENT_PROJECT_VERSION } from '~/features/project/Consts';
import { setIOStore } from '~/stores/EditorStores';
import { setPlatform } from '~/utils/platform';
import { TestMockPlatform } from '~/utils/platform/TestMockPlatform';
import { disposeWebGLCanvas } from '../../../../support/e2e';
import { buildLayer, registerLayers, resetStore, setupWebGL } from '../../history/helpers';

const SIZE = 8;

function makePattern(size: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (x + y * size) * 4;
      out[idx] = (x * 31) % 256;
      out[idx + 1] = (y * 47) % 256;
      out[idx + 2] = (x + y) % 256;
      out[idx + 3] = 255;
    }
  }
  return out;
}

const sameBytes = (actual: Uint8Array, expected: Uint8Array) => expect(Array.from(actual)).toEqual(Array.from(expected));

/**
 * a save assembles for long enough that the user can undo halfway through it. frasco's own tests cover what
 * `exportPacked` hands back in that case; this covers the part only sledge can see - that those bytes survive
 * being packed into a `.sledge`, read back out, and pushed onto a fresh layer.
 */
describe('io/project/save interrupted by an undo (e2e)', () => {
  let platform: TestMockPlatform;
  let written: Uint8Array | undefined;

  beforeEach(() => {
    platform = new TestMockPlatform();
    setPlatform(platform);
    platform.core.isTauri = vi.fn(() => true) as any;

    setupWebGL();
    const layers = [buildLayer('a')];
    resetStore(layers, { width: SIZE, height: SIZE });
    registerLayers(layers, SIZE, SIZE, makePattern(SIZE));

    setIOStore('openAs', 'project');
    setIOStore('savedLocation', { path: 'C:/work', name: 'demo.sledge' });
    setIOStore('loadProjectVersion', { project: CURRENT_PROJECT_VERSION, sledge: '1.0.0' });
    setIOStore('recentFiles', []);

    written = undefined;
    platform.dialog.save = vi.fn(async () => 'C:/work/demo.sledge') as any;
    platform.dialog.confirm = vi.fn(async () => true) as any;
    platform.fs.writeFile = vi.fn(async (_path: string, data: Uint8Array) => {
      written = data;
    }) as any;
    platform.fs.exists = vi.fn(async () => false) as any;
    platform.fs.mkdir = vi.fn(async () => undefined) as any;
    platform.fs.rename = vi.fn(async () => undefined) as any;
    platform.fs.remove = vi.fn(async () => undefined) as any;
    platform.path.appDataDir = vi.fn(async () => 'C:/AppData') as any;
    platform.app.getVersion = vi.fn(async () => '1.2.3') as any;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    disposeWebGLCanvas();
    document.body.innerHTML = '';
  });

  it('writes a file that still loads, with the history intact', async () => {
    const pattern = projectSession.exportLayerRgbaSync('a');
    projectSession.clearLayer('a', { register: true });
    const cleared = projectSession.exportLayerRgbaSync('a');

    // Trigger an undo midway through chunk export to confirm the in-flight save remains pinned
    // to the exact immutable point-in-time state when the save started.
    let triggeredUndo = false;
    const origExportChunk = projectSession.tileBacking.exportChunkAsync.bind(projectSession.tileBacking);
    vi.spyOn(projectSession.tileBacking, 'exportChunkAsync').mockImplementation(async (id) => {
      const res = await origExportChunk(id);
      if (!triggeredUndo) {
        triggeredUndo = true;
        projectSession.undo();
      }
      return res;
    });

    expect(await saveProject('demo.sledge', 'C:/work')).toBe('saved');
    expect(written).toBeDefined();

    const unpacked = unpackProjectV3(written!);
    expect(unpacked.data.timeline).toHaveLength(2);
    expect(unpacked.data.cursor).toBe(1);

    const result = await ProjectLoader.fromProjectObj({ project: written! }).load();
    expect(result.ok).toBe(true);

    // The save captured the pre-undo state, so reload starts on cleared, undo restores pattern, redo returns to cleared.
    sameBytes(new Uint8Array(projectSession.exportLayerRgbaSync('a')), new Uint8Array(cleared));

    projectSession.undo();
    sameBytes(new Uint8Array(projectSession.exportLayerRgbaSync('a')), new Uint8Array(pattern));

    projectSession.redo();
    sameBytes(new Uint8Array(projectSession.exportLayerRgbaSync('a')), new Uint8Array(cleared));
  });
});

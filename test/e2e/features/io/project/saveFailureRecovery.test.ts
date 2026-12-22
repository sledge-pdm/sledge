import type { TileStore } from '@sledge-pdm/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { project } from '~/engine';
import { isBusy } from '~/features/busy';
import { saveProject } from '~/features/io/project/ProjectSave';
import { CURRENT_PROJECT_VERSION } from '~/features/project/Consts';
import { setIOStore } from '~/stores/EditorStores';
import { setPlatform } from '~/utils/platform';
import { TestMockPlatform } from '~/utils/platform/TestMockPlatform';
import { disposeWebGLCanvas } from '../../../../support/e2e';
import { buildLayer, registerLayers, resetStore, setupWebGL } from '../../history/helpers';

const SIZE = 8;

const makeSeed = (r: number) => {
  const buf = new Uint8ClampedArray(SIZE * SIZE * 4);
  buf[0] = r;
  buf[3] = 255;
  return buf;
};

/**
 * Failure recovery for the non-filesystem stretches of save assembly: tile chunk export/compression and
 * container packing. Both hold the window while running, so both must release it and leave the editor able
 * to save again when they fail.
 */
describe('io/project/save recovery after a failure (e2e)', () => {
  let platform: TestMockPlatform;

  beforeEach(() => {
    platform = new TestMockPlatform();
    setPlatform(platform);
    platform.core.isTauri = vi.fn(() => true) as any;

    setupWebGL();
    const layers = [buildLayer('a'), buildLayer('b')];
    resetStore(layers, { width: SIZE, height: SIZE });
    registerLayers([layers[0]], SIZE, SIZE, makeSeed(10));
    registerLayers([layers[1]], SIZE, SIZE, makeSeed(20));

    setIOStore('openAs', 'project');
    setIOStore('savedLocation', { path: 'C:/work', name: 'demo.sledge' });
    setIOStore('loadProjectVersion', { project: CURRENT_PROJECT_VERSION, sledge: '1.0.0' });
    setIOStore('recentFiles', []);

    platform.dialog.save = vi.fn(async () => 'C:/work/demo.sledge') as any;
    platform.dialog.confirm = vi.fn(async () => true) as any;
    platform.fs.writeFile = vi.fn(async () => undefined) as any;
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

  it('recovers after chunk export fails', async () => {
    vi.spyOn(project.tiles as TileStore, 'exportChunk').mockImplementationOnce(() => {
      throw new Error('chunk export failed');
    });

    await expect(saveProject('demo.sledge', 'C:/work')).resolves.toBe('failed');
    expect(platform.fs.writeFile).not.toHaveBeenCalled();
    expect(isBusy()).toBe(false);

    // the editor is usable again, and the next save succeeds
    await expect(saveProject('demo.sledge', 'C:/work')).resolves.toBe('saved');
    expect(platform.fs.writeFile).toHaveBeenCalledTimes(1);
  });

  it('recovers after assembly/packing fails', async () => {
    vi.spyOn(project.io, 'exportV3Bytes').mockRejectedValueOnce(new Error('pack failed'));

    await expect(saveProject('demo.sledge', 'C:/work')).resolves.toBe('failed');
    // the failure came before any bytes existed, so nothing was written over the existing project
    expect(platform.fs.writeFile).not.toHaveBeenCalled();
    expect(isBusy()).toBe(false);

    await expect(saveProject('demo.sledge', 'C:/work')).resolves.toBe('saved');
    expect(platform.fs.writeFile).toHaveBeenCalledTimes(1);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { project } from '~/engine';
import { loadProject } from '~/features/io/project/ProjectLoader';
import { ErrorTypes } from '~/features/io/types/LoadError';
import { isProjectChanged, markProjectChanged } from '~/features/project';
import { CURRENT_PROJECT_VERSION } from '~/features/project/Consts';
import { ioStore, setIOStore } from '~/stores/EditorStores';
import { setPlatform } from '~/utils/platform';
import { TestMockPlatform } from '~/utils/platform/TestMockPlatform';

describe('io/project/ProjectLoader (e2e)', () => {
  let platform: TestMockPlatform;

  beforeEach(() => {
    platform = new TestMockPlatform();
    setPlatform(platform);

    setIOStore('openAs', 'new_project');
    setIOStore('savedLocation', { path: undefined, name: undefined });
    setIOStore('recentFiles', []);
    markProjectChanged();

    project.io.resetEmpty({ width: 16, height: 16 });

    platform.fs.exists = vi.fn(async () => true) as any;
    platform.app.getVersion = vi.fn(async () => '1.0.0') as any;
  });

  it('fromNew initializes project metadata', async () => {
    const result = await loadProject({ type: 'new', option: { width: 32, height: 24 } });

    expect(result).toEqual({ ok: true, type: 'new' });
    expect(ioStore.openAs).toBe('new_project');
    expect(ioStore.loadProjectVersion).toEqual({
      project: CURRENT_PROJECT_VERSION,
      sledge: '1.0.0',
    });
    expect(isProjectChanged()).toBe(false);
    expect(project.canvas.size).toEqual({ width: 32, height: 24 });
    expect(project.layers.list).toHaveLength(1);
  });

  it('fromPath returns FILE_NOT_FOUND when target path does not exist', async () => {
    platform.fs.exists = vi.fn(async () => false) as any;

    const result = await loadProject({ type: 'path', option: { path: 'C:/work/missing.sledge' } });

    expect(result.ok).toBe(false);
    expect(result.type).toBe('path');
    expect(result.error?.type).toBe(ErrorTypes.FILE_NOT_FOUND);
    expect(result.path).toBe('C:/work/missing.sledge');
  });

  it('fromClipboard returns FAILED_LOAD_RUNTIME when clipboard image is unavailable', async () => {
    platform.clipboard.readImage = vi.fn(async () => {
      throw new Error('clipboard read failed');
    }) as any;

    const result = await loadProject({ type: 'clipboard', option: { name: 'clip' } });

    expect(result.ok).toBe(false);
    expect(result.type).toBe('clipboard');
    expect(result.error?.type).toBe(ErrorTypes.FAILED_LOAD_RUNTIME);
    expect(result.error?.detail).toContain('clipboard');
  });
});

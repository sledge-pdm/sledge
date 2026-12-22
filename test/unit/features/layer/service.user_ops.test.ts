import { BlendMode } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { project } from '~/engine';
import { clearLayersFromUser, removeLayersFromUser, setActiveLayerId } from '~/features/layer/service';
import { setGlobalConfig } from '~/stores/GlobalStores';
import { setPlatform } from '~/utils/platform';
import { TestMockPlatform } from '~/utils/platform/TestMockPlatform';

const layer = (id: string, visible: boolean = true) => ({
  id,
  name: id.toUpperCase(),
  visible,
  opacity: 1,
  blendMode: BlendMode.normal,
});

describe('layer service user operations', () => {
  let platform: TestMockPlatform;

  beforeEach(() => {
    platform = new TestMockPlatform();
    setPlatform(platform);

    project.io.resetWithLayers([layer('l1', true), layer('l2', true), layer('l3', false)], { width: 4, height: 4 });
    project.layers.setActive('l1');
    project.layers.setSelected(false, new Set<string>());

    setGlobalConfig('editor', 'requireConfirmBeforeLayerRemove', true);
    setGlobalConfig('editor', 'requireConfirmBeforeLayerClear', true);

    project.history.clear();
  });

  it('removeLayersFromUser does nothing when no target exists', async () => {
    project.layers.setActive('');

    await removeLayersFromUser([]);

    expect(project.layers.list.map((item) => item.id)).toEqual(['l1', 'l2', 'l3']);
  });

  it('removeLayersFromUser rejects removing all layers', async () => {
    project.layers.setSelected(true, new Set(['l1', 'l2', 'l3']));

    await removeLayersFromUser();

    expect(project.layers.list.map((item) => item.id)).toEqual(['l1', 'l2', 'l3']);
  });

  it('removeLayersFromUser respects confirmation result and leaves selection when cancelled', async () => {
    platform.dialog.confirm = vi.fn(async () => false) as any;
    project.layers.setSelected(true, new Set(['l1', 'l2']));

    await removeLayersFromUser();

    expect(project.layers.list.map((item) => item.id)).toEqual(['l1', 'l2', 'l3']);
    expect(project.layers.selectionEnabled).toBe(true);
    expect(Array.from(project.layers.selectedIds)).toEqual(['l1', 'l2']);
  });

  it('removeLayersFromUser removes targets and resets selection', async () => {
    setGlobalConfig('editor', 'requireConfirmBeforeLayerRemove', false);
    project.layers.setSelected(true, new Set(['l1', 'l2']));

    await removeLayersFromUser();

    expect(project.layers.list.map((item) => item.id)).toEqual(['l3']);
    expect(project.layers.selectionEnabled).toBe(false);
    expect(Array.from(project.layers.selectedIds)).toEqual([]);
  });

  it('clearLayersFromUser keeps state when confirmation is cancelled', async () => {
    platform.dialog.confirm = vi.fn(async () => false) as any;
    project.layers.setSelected(true, new Set(['l1', 'l2']));

    await clearLayersFromUser();

    expect(project.layers.list.map((item) => item.id)).toEqual(['l1', 'l2', 'l3']);
    expect(project.layers.selectionEnabled).toBe(true);
    expect(Array.from(project.layers.selectedIds)).toEqual(['l1', 'l2']);
  });

  it('setActiveLayerId blocks switching to hidden layer', () => {
    setActiveLayerId('l3');

    expect(project.layers.activeId).toBe('l1');
  });

  it('setActiveLayerId switches to visible layer', () => {
    setActiveLayerId('l2');

    expect(project.layers.activeId).toBe('l2');
  });
});

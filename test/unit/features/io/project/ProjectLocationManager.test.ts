import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyProjectLocation,
  applyProjectLocationFromPath,
  applyProjectLocationFromPathOrEmpty,
} from '~/features/io/project/ProjectLocationManager';
import { ioStore, setIOStore } from '~/stores/EditorStores';

describe('ProjectLocationManager', () => {
  beforeEach(() => {
    setIOStore('savedLocation', { path: undefined, name: undefined });
    setIOStore('openAs', 'new_project');
  });

  it('applyProjectLocation sets saved location and openAs for project mode', () => {
    applyProjectLocation({ path: 'C:/work', name: 'sample.sledge' }, 'project');

    expect(ioStore.savedLocation).toEqual({ path: 'C:/work', name: 'sample.sledge' });
    expect(ioStore.openAs).toBe('project');
  });

  it('applyProjectLocation sets openAs for non-project modes', () => {
    applyProjectLocation({ path: 'C:/work', name: 'sample.png' }, 'image');

    expect(ioStore.savedLocation).toEqual({ path: 'C:/work', name: 'sample.png' });
    expect(ioStore.openAs).toBe('image');
  });

  it('applyProjectLocation with undefined clears active location', () => {
    applyProjectLocation(undefined, 'new_project');
    expect(ioStore.savedLocation).toEqual({ path: undefined, name: undefined });
    expect(ioStore.openAs).toBe('new_project');
  });

  it('applyProjectLocationFromPath parses path and applies project mode', () => {
    const parsed = applyProjectLocationFromPath('C:\\Users\\foo\\bar\\demo.sledge', 'project');

    expect(parsed).toEqual({
      path: 'C:/Users/foo/bar',
      name: 'demo.sledge',
    });
    expect(ioStore.savedLocation).toEqual(parsed);
    expect(ioStore.openAs).toBe('project');
  });

  it('applyProjectLocationFromPath returns undefined for invalid path', () => {
    const parsed = applyProjectLocationFromPath('invalid', 'project');
    expect(parsed).toBeUndefined();
  });

  it('applyProjectLocationFromPathOrEmpty clears location when path is invalid', () => {
    setIOStore('savedLocation', { path: 'C:/work', name: 'sample.sledge' });

    const parsed = applyProjectLocationFromPathOrEmpty('invalid', 'image');

    expect(parsed).toBeUndefined();
    expect(ioStore.savedLocation).toEqual({ path: undefined, name: undefined });
    expect(ioStore.openAs).toBe('image');
  });
});

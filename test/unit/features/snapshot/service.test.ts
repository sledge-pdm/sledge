import type { NamedSnapshot } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { project } from '~/engine';
import { addSnapshot, overwriteSnapshotWithName } from '~/features/snapshot/service';
import { projectStore } from '~/stores/RuntimeProjectStore';

const makeSnapshot = (id: string, name: string): NamedSnapshot => ({
  id,
  name,
  createdAt: 1,
  canvasSize: { ...project.canvas.size },
  background: [...project.canvas.background],
  layers: [...project.layers.list],
  selection: null,
  images: [],
  thumbnail: undefined,
});

describe('snapshot service', () => {
  beforeEach(() => {
    project.io.initNew({ width: 8, height: 8 });
  });

  it('addSnapshot appends a zero-copy V3 snapshot entry', () => {
    addSnapshot(makeSnapshot('s1', 'snap 1'));
    expect(projectStore.snapshots).toHaveLength(1);
    expect(projectStore.snapshots[0].id).toBe('s1');
  });

  it('overwriteSnapshotWithName replaces existing snapshot by name', () => {
    addSnapshot(makeSnapshot('s1', 'same-name'));
    addSnapshot(makeSnapshot('s2', 'other'));
    overwriteSnapshotWithName('same-name', makeSnapshot('s3', 'same-name'));

    expect(projectStore.snapshots).toHaveLength(2);
    expect(projectStore.snapshots[0].id).toBe('s3');
    expect(projectStore.snapshots[1].id).toBe('s2');
  });

  it('overwriteSnapshotWithName appends when name does not exist', () => {
    addSnapshot(makeSnapshot('s1', 'one'));
    overwriteSnapshotWithName('new', makeSnapshot('s2', 'new'));

    expect(projectStore.snapshots).toHaveLength(2);
    expect(projectStore.snapshots[1].id).toBe('s2');
  });
});

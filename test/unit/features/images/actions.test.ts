import type { ImageAddInput } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { project } from '~/engine';
import { insertImage, removeImage, updateImage } from '~/features/images/actions';

const createPayload = (id: string): ImageAddInput => ({
  id,
  name: id,
  bytes: new Uint8Array([1, 2, 3, 4]),
  mimeType: 'image/png',
  base: { width: 2, height: 2 },
  transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
  opacity: 1,
  visible: true,
});

describe('images actions', () => {
  beforeEach(() => {
    project.io.initNew({ width: 16, height: 16 });
    project.history.clear();
  });

  it('insertImage inserts image item and registers history by default', () => {
    insertImage(createPayload('e1'));

    expect(project.images.items.map((e) => e.id)).toEqual(['e1']);
    expect(project.images.getBytes('e1')?.mimeType).toBe('image/png');
    expect(project.history.canUndo).toBe(true);

    project.history.undo();
    expect(project.images.items).toHaveLength(0);
    project.history.redo();
    expect(project.images.items.map((e) => e.id)).toEqual(['e1']);
  });

  it('updateImage mutates item, supports replaceRevisionId, and registers history when values changed', () => {
    insertImage(createPayload('e1'), { register: false });

    const rev1 = updateImage('e1', { opacity: 0.6 }, { register: true });
    expect(rev1).toBeDefined();
    expect(project.history.getUndoRevisions()).toHaveLength(1);

    updateImage('e1', { opacity: 0.2 }, { register: true, replaceRevisionId: rev1 });
    expect(project.history.getUndoRevisions()).toHaveLength(1);
    expect(project.images.items[0].opacity).toBe(0.2);
  });

  it('updateImage skips history when register is false or item does not exist', () => {
    insertImage(createPayload('e1'), { register: false });

    updateImage('e1', { visible: false }, { register: false });
    updateImage('missing', { visible: false }, { register: true });

    expect(project.history.canUndo).toBe(false);
  });

  it('removeImage updates selectedId and removes stored image', () => {
    insertImage(createPayload('e1'), { register: false });
    insertImage(createPayload('e2'), { register: false });
    project.images.setSelected('e2');

    removeImage('e2');

    expect(project.images.get('e2')).toBeUndefined();
    expect(project.images.get('e1')).toBeDefined();
    expect(project.images.selectedId).toBe('e1');
    expect(project.history.canUndo).toBe(true);
  });
});

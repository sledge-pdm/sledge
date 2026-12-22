import { beforeEach, describe, expect, it } from 'vitest';
import { clipZoom, normalizeRotation } from '~/features/canvas/service';
import { defaultInteractStore } from '~/stores/editor/InteractStore';
import { setInteractStore } from '~/stores/EditorStores';

describe('canvas service', () => {
  beforeEach(() => {
    setInteractStore({
      ...defaultInteractStore,
      initialZoom: 2,
      zoomMinFromInitial: 0.5,
      zoomMaxFromInitial: 3,
    });
  });

  it('clipZoom clamps values to min/max range derived from initialZoom', () => {
    expect(clipZoom(0.1)).toBe(1);
    expect(clipZoom(3.5)).toBe(3.5);
    expect(clipZoom(10)).toBe(6);
  });

  it('normalizeRotation keeps values in (-180, 180] space', () => {
    expect(normalizeRotation(270)).toBe(-90);
    expect(normalizeRotation(-181)).toBe(179);
    expect(normalizeRotation(180)).toBe(180);
    expect(normalizeRotation(-180)).toBe(-180);
  });
});

import { BlendMode, createEmptySurface } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { backgroundModeToRgba, createLayer, getBlendModeName, rgbaToBackgroundMode } from '~/features/layer/model';
import { setProjectStore } from '~/stores/RuntimeProjectStore';

describe('layer model', () => {
  beforeEach(() => {
    const surface = createEmptySurface('rgba8');
    setProjectStore('layers', 'layers', [
      { id: 'l1', name: 'Layer', kind: 'raster', visible: true, opacity: 1, blendMode: BlendMode.normal, surface },
      { id: 'l2', name: 'Layer 2', kind: 'raster', visible: true, opacity: 1, blendMode: BlendMode.normal, surface },
      { id: 'l3', name: 'Layer 4', kind: 'raster', visible: true, opacity: 1, blendMode: BlendMode.normal, surface },
    ]);
  });

  it('converts between background RGBA and BackgroundMode', () => {
    expect(rgbaToBackgroundMode([0, 0, 0, 0])).toBe('transparent');
    expect(rgbaToBackgroundMode([255, 255, 255, 255])).toBe('white');
    expect(rgbaToBackgroundMode([0, 0, 0, 255])).toBe('black');
    expect(rgbaToBackgroundMode([51, 102, 153, 255])).toBe('custom');

    expect(backgroundModeToRgba('transparent')).toEqual([0, 0, 0, 0]);
    expect(backgroundModeToRgba('white')).toEqual([255, 255, 255, 255]);
    expect(backgroundModeToRgba('black')).toEqual([0, 0, 0, 255]);
    expect(backgroundModeToRgba('custom', '#336699')).toEqual([51, 102, 153, 255]);
  });

  it('createLayer assigns next available numbered name when checkUnique is true', () => {
    const created = createLayer(
      {
        name: 'Layer',
        visible: true,
        opacity: 1,
        blendMode: BlendMode.normal,
      },
      true
    );

    expect(created.name).toBe('Layer 3');
    expect(created.kind).toBe('raster');
  });

  it('createLayer keeps original name when checkUnique is false', () => {
    const created = createLayer(
      {
        name: 'Layer',
        visible: true,
        opacity: 1,
        blendMode: BlendMode.normal,
      },
      false
    );

    expect(created.name).toBe('Layer');
  });

  it('getBlendModeName resolves known modes', () => {
    expect(getBlendModeName(BlendMode.normal)).toBe('normal');
  });
});

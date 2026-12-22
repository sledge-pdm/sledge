import { BlendMode } from '@sledge-pdm/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { project } from '~/engine';
import { backgroundModeToRgba, getNumberUniqueLayerName, rgbaToBackgroundMode } from '~/features/layer/model';

describe('layer model', () => {
  beforeEach(() => {
    project.io.resetWithLayers(
      [
        { id: 'l1', name: 'Layer', visible: true, opacity: 1, blendMode: BlendMode.normal },
        { id: 'l2', name: 'Layer 2', visible: true, opacity: 1, blendMode: BlendMode.normal },
        { id: 'l3', name: 'Layer 4', visible: true, opacity: 1, blendMode: BlendMode.normal },
      ],
      { width: 4, height: 4 }
    );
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

  it('getNumberUniqueLayerName assigns next available numbered name', () => {
    expect(getNumberUniqueLayerName('Layer')).toBe('Layer 3');
  });
});

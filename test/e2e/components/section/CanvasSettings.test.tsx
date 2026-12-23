import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import CanvasSettings from '~/components/section/project/CanvasSettings';
import { project } from '~/engine';
import { disposeWebGLCanvas } from '../../../support/e2e';
import { setupWebGL } from '../../features/history/helpers';

describe('CanvasSettings background controls (e2e)', () => {
  let root: HTMLDivElement;
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    document.body.innerHTML = '';
    setupWebGL();
    project.io.initNew({ width: 16, height: 16 });
    root = document.createElement('div');
    document.body.appendChild(root);
    dispose = render(() => <CanvasSettings />, root);
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    disposeWebGLCanvas();
    document.body.innerHTML = '';
  });

  it('renders transparent checkerboard ColorBox and switches canvas background via presets and custom hex input', () => {
    const transparentPreset = root.querySelector<HTMLElement>('[data-bg-preset="transparent"]')!;
    const whitePreset = root.querySelector<HTMLElement>('[data-bg-preset="white"]')!;
    const grayPreset = root.querySelector<HTMLElement>('[data-bg-preset="gray"]')!;
    const blackPreset = root.querySelector<HTMLElement>('[data-bg-preset="black"]')!;
    const customBox = root.querySelector<HTMLElement>('[data-bg-custom]')!;
    const hexInput = root.querySelector<HTMLInputElement>('input[aria-label="Custom canvas background hex color"]')!;

    // Default project background is transparent -> checkerboard class present & double-ring selection rendered.
    expect(transparentPreset.querySelector('.color-box-transparent')).toBeTruthy();
    expect(transparentPreset.querySelector('.color-box-selected')).toBeTruthy();
    expect(customBox.querySelector('.color-box-selected')).toBeNull();

    // Clicking presets updates canvas background and moves selection indicator.
    whitePreset.querySelector<HTMLElement>('.color-box-outer')!.click();
    expect(project.canvas.background).toEqual([255, 255, 255, 255]);
    expect(whitePreset.querySelector('.color-box-selected')).toBeTruthy();
    expect(transparentPreset.querySelector('.color-box-selected')).toBeNull();

    grayPreset.querySelector<HTMLElement>('.color-box-outer')!.click();
    expect(project.canvas.background).toEqual([128, 128, 128, 255]);
    expect(grayPreset.querySelector('.color-box-selected')).toBeTruthy();

    blackPreset.querySelector<HTMLElement>('.color-box-outer')!.click();
    expect(project.canvas.background).toEqual([0, 0, 0, 255]);
    expect(blackPreset.querySelector('.color-box-selected')).toBeTruthy();

    // Entering a valid custom hex applies it and selects the custom swatch.
    hexInput.value = '#336699';
    hexInput.dispatchEvent(new Event('input', { bubbles: true }));
    hexInput.dispatchEvent(new Event('blur', { bubbles: true }));
    expect(project.canvas.background).toEqual([0x33, 0x66, 0x99, 255]);
    expect(customBox.querySelector('.color-box-selected')).toBeTruthy();
    expect(hexInput.value).toBe('#336699');

    // Invalid hex reverts to the last valid custom hex on blur.
    hexInput.value = '#ZZZZ';
    hexInput.dispatchEvent(new Event('input', { bubbles: true }));
    hexInput.dispatchEvent(new Event('blur', { bubbles: true }));
    expect(hexInput.value).toBe('#336699');
    expect(project.canvas.background).toEqual([0x33, 0x66, 0x99, 255]);

    // Picking via native color input updates background and hex text.
    const colorPicker = root.querySelector<HTMLInputElement>('input[type="color"]')!;
    colorPicker.value = '#12ab34';
    colorPicker.dispatchEvent(new Event('change', { bubbles: true }));
    expect(project.canvas.background).toEqual([0x12, 0xab, 0x34, 255]);
    expect(hexInput.value).toBe('#12AB34');

    // Re-initializing a transparent project returns selection to transparent.
    project.io.initNew({ width: 16, height: 16 });
    expect(transparentPreset.querySelector('.color-box-selected')).toBeTruthy();
    expect(customBox.querySelector('.color-box-selected')).toBeNull();
  });
});

import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import CanvasBackgroundItem from '~/components/section/editor/layer/CanvasBackgroundItem';
import { project } from '~/engine';
import { disposeWebGLCanvas } from '../../../support/e2e';
import { setupWebGL } from '../../features/history/helpers';

describe('CanvasBackgroundItem (e2e)', () => {
  let root: HTMLDivElement;
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    document.body.innerHTML = '';
    setupWebGL();
    project.io.initNew({ width: 16, height: 16 });
    root = document.createElement('div');
    document.body.appendChild(root);
    dispose = render(() => <CanvasBackgroundItem />, root);
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    disposeWebGLCanvas();
    document.body.innerHTML = '';
  });

  const selectDropdownOption = (label: string) => {
    const trigger = root.querySelector<HTMLButtonElement>('button.dropdown-trigger');
    expect(trigger).toBeTruthy();
    trigger!.click();
    const item = Array.from(document.querySelectorAll<HTMLElement>('ul.menu li')).find((el) => el.textContent?.trim() === label);
    expect(item).toBeTruthy();
    item!.click();
  };

  it('stays in Custom mode and renders the color picker when selecting Custom from Transparent or White', () => {
    expect(root.querySelector('input[type="color"]')).toBeNull();

    // Selecting Custom from Transparent when default customColor is #FFFFFF must stay Custom
    selectDropdownOption('Custom');
    expect(root.querySelector('input[type="color"]')).toBeTruthy();
    expect(root.querySelector('.dropdown-item-text')?.textContent?.trim()).toBe('Custom');

    // Selecting White hides the picker, and re-selecting Custom with #FFFFFF still reveals it
    selectDropdownOption('White');
    expect(root.querySelector('input[type="color"]')).toBeNull();
    expect(project.canvas.background).toEqual([255, 255, 255, 255]);

    selectDropdownOption('Custom');
    const colorInput = root.querySelector<HTMLInputElement>('input[type="color"]');
    expect(colorInput).toBeTruthy();
    expect(root.querySelector('.dropdown-item-text')?.textContent?.trim()).toBe('Custom');

    // Picking a custom color updates the canvas background and stays in Custom mode
    colorInput!.value = '#336699';
    colorInput!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(project.canvas.background).toEqual([0x33, 0x66, 0x99, 255]);
    expect(root.querySelector('.dropdown-item-text')?.textContent?.trim()).toBe('Custom');

    // Loading a new transparent project resets the dropdown out of Custom
    project.io.initNew({ width: 16, height: 16 });
    expect(root.querySelector('input[type="color"]')).toBeNull();
    expect(root.querySelector('.dropdown-item-text')?.textContent?.trim()).toBe('Transparent');
  });
});

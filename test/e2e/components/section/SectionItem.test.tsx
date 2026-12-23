import { createSignal } from 'solid-js';
import { reconcile } from 'solid-js/store';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SectionItem from '~/components/section/SectionItem';
import { appearanceStore, setAppearanceStore } from '~/stores/EditorStores';
import { createDefaultAppearanceStore } from '~/stores/editor/AppearanceStore';
import { setPlatform } from '~/utils/platform';
import { TestMockPlatform } from '~/utils/platform/TestMockPlatform';

describe('SectionItem layout & collapse (e2e)', () => {
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    setPlatform(new TestMockPlatform());
    setAppearanceStore(reconcile(createDefaultAppearanceStore()));
    document.body.innerHTML = '';
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.innerHTML = '';
  });

  it('hides collapsed body with display:none without unmounting child state and persists across remount', () => {
    let mountCount = 0;
    const StatefulChild = () => {
      mountCount++;
      const [count, setCount] = createSignal(0);
      return (
        <button data-testid='inc' onClick={() => setCount((c) => c + 1)}>
          {count()}
        </button>
      );
    };

    const root = document.createElement('div');
    document.body.appendChild(root);

    dispose = render(
      () => (
        <SectionItem id='editor.color' title='color.' sizing='fixed' expandable>
          <StatefulChild />
        </SectionItem>
      ),
      root
    );

    const sectionEl = root.querySelector<HTMLElement>('[data-subsection-id="editor.color"]')!;
    const headerEl = sectionEl.firstElementChild as HTMLElement;
    const bodyEl = sectionEl.children[1] as HTMLElement;
    const btn = root.querySelector<HTMLButtonElement>('[data-testid="inc"]')!;

    btn.click();
    expect(btn.textContent).toBe('1');
    expect(mountCount).toBe(1);

    // Collapse: body hidden via display:none, child remains mounted with state intact.
    headerEl.click();
    expect(sectionEl.dataset.expanded).toBe('false');
    expect(getComputedStyle(bodyEl).display).toBe('none');
    expect(appearanceStore.collapsedSubsections['editor.color']).toBe(true);
    expect(mountCount).toBe(1);

    // Re-expand: same child instance, state preserved.
    headerEl.click();
    expect(sectionEl.dataset.expanded).toBe('true');
    expect(getComputedStyle(bodyEl).display).not.toBe('none');
    expect(root.querySelector<HTMLButtonElement>('[data-testid="inc"]')!.textContent).toBe('1');
    expect(mountCount).toBe(1);

    // Collapse, unmount, and remount (simulates tab switch).
    headerEl.click();
    expect(appearanceStore.collapsedSubsections['editor.color']).toBe(true);
    dispose();

    dispose = render(
      () => (
        <SectionItem id='editor.color' title='color.' sizing='fixed' expandable>
          <div data-testid='remounted' />
        </SectionItem>
      ),
      root
    );
    const remountedSection = root.querySelector<HTMLElement>('[data-subsection-id="editor.color"]')!;
    expect(remountedSection.dataset.expanded).toBe('false');

    // Resetting store via reconcile restores expanded state.
    setAppearanceStore(reconcile(createDefaultAppearanceStore()));
    expect(remountedSection.dataset.expanded).toBe('true');
  });

  it('allocates remaining height to fill subsection with internal scroll and reclaims height when fixed subsection collapses', () => {
    const root = document.createElement('div');
    root.style.display = 'flex';
    root.style.flexDirection = 'column';
    root.style.width = '300px';
    root.style.height = '400px';
    document.body.appendChild(root);

    dispose = render(
      () => (
        <>
          <SectionItem id='editor.color' title='color.' sizing='fixed' expandable>
            <div style={{ height: '120px' }} />
          </SectionItem>
          <SectionItem id='editor.layers' title='layers.' sizing='fill' scrollable expandable minHeight={120}>
            <div style={{ height: '800px' }} />
          </SectionItem>
        </>
      ),
      root
    );

    const fixedEl = root.querySelector<HTMLElement>('[data-subsection-id="editor.color"]')!;
    const fillEl = root.querySelector<HTMLElement>('[data-subsection-id="editor.layers"]')!;
    const fillBody = fillEl.children[1] as HTMLElement;

    const initialFixedHeight = fixedEl.getBoundingClientRect().height;
    const initialFillHeight = fillEl.getBoundingClientRect().height;

    expect(initialFixedHeight).toBeGreaterThanOrEqual(135);
    expect(initialFixedHeight).toBeLessThanOrEqual(142);
    expect(Math.round(initialFixedHeight + initialFillHeight)).toBe(400);
    expect(fillBody.scrollHeight).toBeGreaterThan(fillBody.clientHeight);

    // Collapse fixed subsection -> fill subsection expands by the freed ~120px, header stays 16px with no border shift.
    const fixedHeader = fixedEl.firstElementChild as HTMLElement;
    const expandedHeaderHeight = fixedHeader.getBoundingClientRect().height;
    fixedHeader.click();
    const collapsedHeaderHeight = fixedHeader.getBoundingClientRect().height;
    const collapsedFixedHeight = fixedEl.getBoundingClientRect().height;
    const expandedFillHeight = fillEl.getBoundingClientRect().height;

    expect(collapsedHeaderHeight).toBe(expandedHeaderHeight);
    expect(collapsedFixedHeight).toBe(expandedHeaderHeight);
    expect(expandedFillHeight).toBeGreaterThan(initialFillHeight + 100);
    expect(Math.round(collapsedFixedHeight + expandedFillHeight)).toBe(400);
  });

  it('opens and persists a subsection with defaultExpanded={false}', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);

    dispose = render(
      () => (
        <SectionItem id='editor.images' title='images.' sizing='fixed' expandable defaultExpanded={false}>
          <div data-testid='images-body'>body</div>
        </SectionItem>
      ),
      root
    );

    const sectionEl = root.querySelector<HTMLElement>('[data-subsection-id="editor.images"]')!;
    const headerEl = sectionEl.firstElementChild as HTMLElement;
    const bodyEl = sectionEl.children[1] as HTMLElement;

    expect(sectionEl.dataset.expanded).toBe('false');
    expect(getComputedStyle(bodyEl).display).toBe('none');

    // Click to open -> must become expanded and persist across remount.
    headerEl.click();
    expect(sectionEl.dataset.expanded).toBe('true');
    expect(getComputedStyle(bodyEl).display).not.toBe('none');
    expect(appearanceStore.collapsedSubsections['editor.images']).toBe(false);

    dispose();
    dispose = render(
      () => (
        <SectionItem id='editor.images' title='images.' sizing='fixed' expandable defaultExpanded={false}>
          <div data-testid='images-body'>body</div>
        </SectionItem>
      ),
      root
    );
    const remounted = root.querySelector<HTMLElement>('[data-subsection-id="editor.images"]')!;
    expect(remounted.dataset.expanded).toBe('true');

    // Resetting store returns to defaultExpanded={false}.
    setAppearanceStore(reconcile(createDefaultAppearanceStore()));
    expect(remounted.dataset.expanded).toBe('false');
  });

  it('does not collapse when clicking a subHeaderIcon', () => {
    const onIconClick = vi.fn();
    const root = document.createElement('div');
    document.body.appendChild(root);

    dispose = render(
      () => (
        <SectionItem
          id='editor.images'
          title='images.'
          sizing='fixed'
          expandable
          subHeaderIcons={[
            {
              src: '/assets/icons/misc/add.png',
              onClick: onIconClick,
            },
          ]}
        >
          <div>body</div>
        </SectionItem>
      ),
      root
    );

    const sectionEl = root.querySelector<HTMLElement>('[data-subsection-id="editor.images"]')!;
    const iconBtn = sectionEl.querySelectorAll<HTMLElement>('.icon')[1]!;
    iconBtn.click();

    expect(onIconClick).toHaveBeenCalledTimes(1);
    expect(sectionEl.dataset.expanded).toBe('true');
  });
});

import { reconcile } from 'solid-js/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  saveEditorStateImmediate: vi.fn(),
}));

vi.mock('~/features/io/editor/save', () => ({
  saveEditorStateImmediate: mocks.saveEditorStateImmediate,
}));

import {
  getTabContent,
  getTabContentShownSide,
  isSubsectionExpanded,
  isTabContentShown,
  setSubsectionExpanded,
  showTabContent,
  toggleTabContent,
} from '~/features/config/TabContentController';
import { appearanceStore, setAppearanceStore } from '~/stores/EditorStores';
import { createDefaultAppearanceStore } from '~/stores/editor/AppearanceStore';

function resetAppearanceState() {
  setAppearanceStore(reconcile(createDefaultAppearanceStore()));
}

describe('features/config/TabContentController', () => {
  beforeEach(() => {
    resetAppearanceState();
    mocks.saveEditorStateImmediate.mockReset();
  });

  it('shows hidden tab content on requested side', () => {
    setAppearanceStore('leftSide', 'content', 'editor');
    setAppearanceStore('rightSide', 'content', 'project');

    showTabContent('history', 'leftSide');

    expect(appearanceStore.leftSide.content).toBe('history');
    expect(appearanceStore.rightSide.content).toBe('project');
  });

  it('keeps tab content on currently shown side when showTabContent is called', () => {
    setAppearanceStore('leftSide', 'content', 'editor');
    setAppearanceStore('rightSide', 'content', 'history');

    showTabContent('history', 'leftSide');

    expect(appearanceStore.rightSide.content).toBe('history');
    expect(appearanceStore.leftSide.content).toBe('editor');
  });

  it('toggleTabContent hides content when already shown somewhere', () => {
    setAppearanceStore('rightSide', 'content', 'export');

    toggleTabContent('leftSide', 'export');

    expect(appearanceStore.rightSide.content).toBeUndefined();
  });

  it('toggleTabContent shows content on requested side when hidden', () => {
    setAppearanceStore('leftSide', 'content', undefined);
    setAppearanceStore('rightSide', 'content', undefined);

    toggleTabContent('leftSide', 'effects');

    expect(appearanceStore.leftSide.content).toBe('effects');
  });

  it('reports shown state and shown side for tabs', () => {
    setAppearanceStore('leftSide', 'content', 'effects');
    setAppearanceStore('rightSide', 'content', 'project');

    expect(isTabContentShown('effects')).toBe(true);
    expect(getTabContentShownSide('effects')).toBe('leftSide');
    expect(isTabContentShown('history')).toBe(false);
    expect(getTabContentShownSide('history')).toBeUndefined();
  });

  it('returns fallback null content renderer for unknown tab id', () => {
    const known = getTabContent('editor');
    expect(typeof known).toBe('function');

    const unknown = getTabContent('unknown' as any);
    expect(unknown()).toBeNull();
  });

  it('tracks and persists subsection collapsed state including defaultExpanded=false', () => {
    expect(isSubsectionExpanded('editor.images')).toBe(true);
    expect(isSubsectionExpanded('editor.images', false)).toBe(false);

    setSubsectionExpanded('editor.images', true);
    expect(isSubsectionExpanded('editor.images', false)).toBe(true);
    expect(appearanceStore.collapsedSubsections['editor.images']).toBe(false);
    expect(mocks.saveEditorStateImmediate).toHaveBeenCalledWith(['appearanceStore']);

    setSubsectionExpanded('editor.images', false);
    expect(isSubsectionExpanded('editor.images', false)).toBe(false);
    expect(appearanceStore.collapsedSubsections['editor.images']).toBe(true);
    expect(mocks.saveEditorStateImmediate).toHaveBeenCalledTimes(2);
  });
});

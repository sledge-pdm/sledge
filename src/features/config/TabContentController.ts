// Controller to manage tab content (not controls).

import { saveEditorStateImmediate } from '~/features/io/editor/save';
import { appearanceStore, setAppearanceStore } from '~/stores/EditorStores';
import type { SectionSide, SectionTab, SubsectionId } from '~/stores/editor/SidebarLayout';

export const showTabContent = (tab: SectionTab, appearSide: SectionSide) => {
  const shownSide = getTabContentShownSide(tab);
  if (shownSide) {
    // keep shown if shown
    setAppearanceStore(shownSide, 'content', tab);
  } else {
    // if not shown in anywhere, show in specified side
    setAppearanceStore(appearSide, 'content', tab);
  }
};

export const toggleTabContent = (side: SectionSide, tab: SectionTab) => {
  const shownSide = getTabContentShownSide(tab);
  if (shownSide) {
    // hide it from the side whichever the content is shown in
    setAppearanceStore(shownSide, 'content', undefined);
  } else {
    // is not shown in anywhere
    setAppearanceStore(side, 'content', tab);
  }
};

export const isTabContentShown = (tab: SectionTab): boolean => {
  const isSelectedInSomewhere = appearanceStore.leftSide.content === tab || appearanceStore.rightSide.content === tab;
  return isSelectedInSomewhere;
};

export const getTabContentShownSide = (tab: SectionTab): SectionSide | undefined => {
  if (appearanceStore.leftSide.content === tab) return 'leftSide';
  if (appearanceStore.rightSide.content === tab) return 'rightSide';
  return undefined;
};

export const isSubsectionExpanded = (id: SubsectionId, defaultExpanded = true): boolean => {
  const collapsed = appearanceStore.collapsedSubsections?.[id];
  if (typeof collapsed === 'boolean') return !collapsed;
  return defaultExpanded;
};

export const setSubsectionExpanded = (id: SubsectionId, expanded: boolean) => {
  setAppearanceStore('collapsedSubsections', id, !expanded);
  void saveEditorStateImmediate(['appearanceStore']);
};

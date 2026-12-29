import {
  CONTROLS_SPACER,
  DEFAULT_TAB_CONTROLS_BY_SIDE,
  insertControlAtDefaultPlacement,
  isTabControl,
  SIDEBAR_TABS,
  SUBSECTION_IDS,
  type SectionControlsItem,
  type SectionSide,
  type SectionTab,
  type SubsectionId,
} from '~/stores/editor/SidebarLayout';

// px, including the panel's border.
export const SIDE_SECTION_WIDTH_LIMITS: Record<SectionSide, { min: number; max: number }> = {
  leftSide: { min: 275, max: 360 },
  rightSide: { min: 275, max: 360 },
};

export type AppearanceStore = {
  leftSide: {
    controls: SectionControlsItem[];
    controlsVisibility: Partial<Record<SectionTab, boolean>>;
    content?: SectionTab;
    width: number;
  };
  rightSide: {
    controls: SectionControlsItem[];
    controlsVisibility: Partial<Record<SectionTab, boolean>>;
    content?: SectionTab;
    width: number;
  };

  collapsedSubsections: Partial<Record<SubsectionId, boolean>>;
  ruler: boolean;
  floatingController: boolean;
  explorerPath?: string;
};

export const createDefaultAppearanceStore = (): AppearanceStore => ({
  leftSide: {
    controls: [...DEFAULT_TAB_CONTROLS_BY_SIDE.leftSide],
    controlsVisibility: {},
    content: DEFAULT_TAB_CONTROLS_BY_SIDE.leftSide.find(isTabControl),
    width: SIDE_SECTION_WIDTH_LIMITS.leftSide.min,
  },
  rightSide: {
    controls: [...DEFAULT_TAB_CONTROLS_BY_SIDE.rightSide],
    controlsVisibility: {},
    content: DEFAULT_TAB_CONTROLS_BY_SIDE.rightSide.find(isTabControl),
    width: SIDE_SECTION_WIDTH_LIMITS.rightSide.min,
  },

  collapsedSubsections: {},
  ruler: false,
  floatingController: false,
  explorerPath: undefined,
});

export const defaultAppearanceStore: AppearanceStore = createDefaultAppearanceStore();

const tabSideMap = new Map<SectionTab, SectionSide>(SIDEBAR_TABS.map((tab) => [tab.id, tab.defaultSide]));
const validSubsectionIds = new Set<string>(SUBSECTION_IDS);

export const sanitizeAppearanceStore = (state?: Partial<AppearanceStore>): AppearanceStore => {
  const base = createDefaultAppearanceStore();

  const filterValid = (controls: any): SectionControlsItem[] =>
    Array.isArray(controls) ? (controls as SectionControlsItem[]).filter((c) => c === CONTROLS_SPACER || tabSideMap.has(c)) : [];

  const leftRaw = filterValid(state?.leftSide?.controls);
  const rightRaw = filterValid(state?.rightSide?.controls);

  const seen = new Set<SectionTab>();
  // controls are unique across both sides, while each side keeps its own spacer.
  const dedupe = (arr: SectionControlsItem[]) => {
    let hasSpacer = false;
    return arr.filter((c) => {
      if (!isTabControl(c)) return hasSpacer ? false : (hasSpacer = true);
      return !seen.has(c) ? (seen.add(c), true) : false;
    });
  };

  // state saved before the spacer existed: split its controls by their default placement
  const ensureSpacer = (arr: SectionControlsItem[]) =>
    arr.includes(CONTROLS_SPACER)
      ? arr
      : arr.filter(isTabControl).reduce<SectionControlsItem[]>((items, c) => insertControlAtDefaultPlacement(items, c), [CONTROLS_SPACER]);

  let leftControls = ensureSpacer(dedupe([...leftRaw]));
  let rightControls = ensureSpacer(dedupe([...rightRaw]));

  // Add any missing controls to their default side at their default placement
  SIDEBAR_TABS.forEach((def) => {
    if (!seen.has(def.id)) {
      if (def.defaultSide === 'leftSide') {
        leftControls = insertControlAtDefaultPlacement(leftControls, def.id);
      } else {
        rightControls = insertControlAtDefaultPlacement(rightControls, def.id);
      }
      seen.add(def.id);
    }
  });

  const buildVisibility = (controls: SectionControlsItem[], source?: Partial<Record<SectionTab, boolean>>): Partial<Record<SectionTab, boolean>> => {
    const result: Partial<Record<SectionTab, boolean>> = {};
    controls.filter(isTabControl).forEach((c) => {
      const vis = source?.[c];
      result[c] = typeof vis === 'boolean' ? vis : true;
    });
    return result;
  };

  const leftVisibility = buildVisibility(leftControls, state?.leftSide?.controlsVisibility);
  const rightVisibility = buildVisibility(rightControls, state?.rightSide?.controlsVisibility);

  const pickContent = (content: SectionTab | undefined, controls: SectionControlsItem[], fallback?: SectionTab) =>
    content && controls.includes(content) ? content : (controls.find(isTabControl) ?? fallback);

  const leftContent = pickContent(state?.leftSide?.content, leftControls, base.leftSide.content);
  const rightContent = pickContent(state?.rightSide?.content, rightControls, base.rightSide.content);

  const pickWidth = (side: SectionSide, width: unknown) => {
    if (typeof width !== 'number' || !Number.isFinite(width)) return base[side].width;
    const { min, max } = SIDE_SECTION_WIDTH_LIMITS[side];
    return Math.min(max, Math.max(min, width));
  };

  const collapsedSubsections: Partial<Record<SubsectionId, boolean>> = {};
  if (state?.collapsedSubsections && typeof state.collapsedSubsections === 'object') {
    for (const [key, value] of Object.entries(state.collapsedSubsections)) {
      if (validSubsectionIds.has(key) && typeof value === 'boolean') {
        collapsedSubsections[key as SubsectionId] = value;
      }
    }
  }

  return {
    leftSide: {
      controls: leftControls,
      controlsVisibility: leftVisibility,
      content: leftContent,
      width: pickWidth('leftSide', state?.leftSide?.width),
    },
    rightSide: {
      controls: rightControls,
      controlsVisibility: rightVisibility,
      content: rightContent,
      width: pickWidth('rightSide', state?.rightSide?.width),
    },
    collapsedSubsections,
    ruler: state?.ruler ?? base.ruler,
    floatingController: state?.floatingController ?? (state as { onscreenControl?: boolean } | undefined)?.onscreenControl ?? base.floatingController,
    explorerPath: state?.explorerPath ?? base.explorerPath,
  };
};

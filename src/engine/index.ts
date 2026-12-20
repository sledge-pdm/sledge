export { buildBrushPointBitmask, type BrushBitmaskShape } from './BrushOutline';
export { applyCpuBrushStroke, applyEffectCpu, commitFloatingCpu, composeLayersCpu, renderThumbnailCpu, resizeRgbaCpu } from './CpuCompositor';
export {
  ProjectSession,
  type CommitMeta,
  type PaletteChangeApplier,
  type SaveAssemblyPhase,
  type SessionChangeEvent,
  type SessionListener,
  type SessionUIState,
} from './ProjectSession';
export { TileBacking } from './TileBacking';

import { ProjectSession } from './ProjectSession';

/** Singleton project session for the editor window. */
export const projectSession = new ProjectSession();

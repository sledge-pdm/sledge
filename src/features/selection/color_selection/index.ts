export { hasMaskPixels, mergeSelectionMasks, selectColorRangeMask } from './mask';
export {
  applyColorSelection,
  cancelColorSelectionPipette,
  closeColorSelectionDialog,
  completeColorSelectionPipette,
  getColorSelectionPreviewColor,
  getColorSelectionTargetColor,
  isColorSelectionPipetteActive,
  openColorSelectionDialog,
  resetColorSelectionState,
  setColorSelectionMode,
  setColorSelectionTarget,
  setColorSelectionTargetColor,
  setColorSelectionThreshold,
  shouldRestoreToolAfterColorSelectionPipette,
  startColorSelectionPipette,
  syncColorSelectionColorToCurrentColor,
} from './service';
export { colorSelectionStore } from './store';

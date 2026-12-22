import { autoSelectRegionMask, combineSelectionMasks } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { selectionManager } from '~/features/selection/SelectionManager';
import SelectionMask from '~/features/selection/SelectionMask';
import { SelectionBase } from '~/features/tools/behaviors/selection/SelectionBase';
import { ToolArgs } from '~/features/tools/behaviors/ToolBehavior';
import { getPresetOf } from '~/features/tools/ToolController';
import { SelectionEditMode } from '~/stores/editor/InteractStore';

export class AutoSelection extends SelectionBase {
  protected override perfSelectionKind = 'selection.auto';
  protected onStartSelection(args: ToolArgs, mode: SelectionEditMode) {
    this.startPosition = args.position;

    const threshold = (args.presetName ? (getPresetOf('autoSelection', args.presetName) as any)?.threshold : undefined) ?? 0;

    const mask = this.computeRegionMask(args.layerId, args.position, threshold);
    if (!mask) return;

    const back = selectionManager.getBack();
    const { width, height } = project.canvas.size;
    if (!width || !height) return;

    const combineMode = mode === 'add' || mode === 'subtract' ? mode : 'replace';
    const base = combineSelectionMasks(back?.getMask(), mask, combineMode);

    const front = new SelectionMask(width, height);
    front.setMask(base);
    selectionManager.setFront(front);
  }

  protected onMoveSelection(_args: ToolArgs, _mode: SelectionEditMode) {}

  protected onEndSelection(_args: ToolArgs, _mode: SelectionEditMode) {
    selectionManager.commitFrontToBack({ label: 'selection change' });
  }

  protected onCancelSelection(_args: ToolArgs, _mode: SelectionEditMode) {
    selectionManager.clearFront();
  }

  private computeRegionMask(layerId: string, position: { x: number; y: number }, threshold: number): Uint8Array | undefined {
    if (!project.layers.get(layerId)) return undefined;
    const { width, height } = project.canvas.size;
    if (width === 0 || height === 0) return undefined;

    const buffer = project.layers.readRgba(layerId);
    const src = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    return autoSelectRegionMask(src, width, height, position.x, position.y, threshold ?? 0, 4);
  }
}

import { projectSession } from '~/engine';
import { selectionManager } from '~/features/selection/SelectionManager';
import SelectionMask from '~/features/selection/SelectionMask';
import { SelectionBase } from '~/features/tools/behaviors/selection/SelectionBase';
import { ToolArgs } from '~/features/tools/behaviors/ToolBehavior';
import { getPresetOf } from '~/features/tools/ToolController';
import { SelectionEditMode } from '~/stores/editor/InteractStore';
import { auto_select_region_mask } from '~/utils/wasm';

export class AutoSelection extends SelectionBase {
  protected onStartSelection(args: ToolArgs, mode: SelectionEditMode) {
    this.startPosition = args.position;

    const threshold = (args.presetName ? (getPresetOf('autoSelection', args.presetName) as any)?.threshold : undefined) ?? 0;

    const mask = this.computeRegionMask(args.layerId, args.position, threshold);
    if (!mask) return;

    const back = selectionManager.getBack();
    const { width, height } = projectSession.getState().canvasSize;
    if (!width || !height) return;

    let base: Uint8Array;
    if (mode === 'replace') {
      base = new Uint8Array(mask);
    } else {
      base = new Uint8Array(width * height);
      if (back) base.set(back.getMask());
      if (mode === 'add') {
        for (let i = 0; i < mask.length; i++) {
          if (mask[i] === 1) base[i] = 1;
        }
      } else if (mode === 'subtract') {
        for (let i = 0; i < mask.length; i++) {
          if (mask[i] === 1) base[i] = 0;
        }
      }
    }

    const front = new SelectionMask(width, height);
    front.setMask(base);
    selectionManager.setFront(front);
  }

  protected onMoveSelection(_args: ToolArgs, _mode: SelectionEditMode) {}

  protected onEndSelection(_args: ToolArgs, _mode: SelectionEditMode) {
    selectionManager.commitFrontToBack({ label: 'selection change', icon: '/assets/icons/actions/layer.png' });
  }

  protected onCancelSelection(_args: ToolArgs, _mode: SelectionEditMode) {
    selectionManager.clearFront();
  }

  private computeRegionMask(layerId: string, position: { x: number; y: number }, threshold: number): Uint8Array | undefined {
    if (!projectSession.getLayer(layerId)) return undefined;
    const { width, height } = projectSession.getState().canvasSize;
    if (width === 0 || height === 0) return undefined;

    const buffer = projectSession.exportLayerRgbaSync(layerId);
    const src = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    return auto_select_region_mask(src, width, height, position.x, position.y, threshold ?? 0, 4);
  }
}

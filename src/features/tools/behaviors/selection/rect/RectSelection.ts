import { project } from '~/engine';
import { selectionManager } from '~/features/selection/SelectionManager';
import { ToolArgs } from '~/features/tools/behaviors/ToolBehavior';
import { SelectionBase } from '~/features/tools/behaviors/selection/SelectionBase';
import { SelectionEditMode } from '~/stores/editor/InteractStore';

export class RectSelection extends SelectionBase {
  protected override perfSelectionKind = 'selection.rect';
  private baseMaskSnapshot: Uint8Array | undefined;
  private scratchMask: Uint8Array | undefined;
  private width = 0;
  private height = 0;

  protected onStartSelection(args: ToolArgs, mode: SelectionEditMode) {
    this.startPosition = args.position;
    const { width, height } = project.canvas.size;
    this.width = width;
    this.height = height;
    if (width === 0 || height === 0) return;

    const back = selectionManager.getBack();
    this.baseMaskSnapshot = back && back.length === width * height ? new Uint8Array(back) : undefined;
    this.scratchMask = new Uint8Array(width * height);
    this.applyRectToSelection(args.position, mode);
  }

  protected onMoveSelection(args: ToolArgs, mode: SelectionEditMode) {
    this.applyRectToSelection(args.position, mode);
  }

  protected onEndSelection(_args: ToolArgs, _mode: SelectionEditMode) {
    selectionManager.commitFrontToBack({ label: 'selection change' });
    this.baseMaskSnapshot = undefined;
    this.scratchMask = undefined;
  }

  protected onCancelSelection(_args: ToolArgs, _mode: SelectionEditMode) {
    selectionManager.clearFront();
    this.baseMaskSnapshot = undefined;
    this.scratchMask = undefined;
  }

  private applyRectToSelection(position: { x: number; y: number }, mode: SelectionEditMode) {
    if (this.width === 0 || this.height === 0 || !this.scratchMask) return;

    const mask = this.scratchMask;
    if (mode !== 'replace' && this.baseMaskSnapshot) {
      mask.set(this.baseMaskSnapshot);
    } else {
      mask.fill(0);
    }

    const sx = Math.max(0, Math.min(this.width - 1, Math.floor(this.startPosition.x)));
    const sy = Math.max(0, Math.min(this.height - 1, Math.floor(this.startPosition.y)));
    const px = Math.max(0, Math.min(this.width - 1, Math.floor(position.x)));
    const py = Math.max(0, Math.min(this.height - 1, Math.floor(position.y)));

    const x0 = Math.min(sx, px);
    const y0 = Math.min(sy, py);
    const x1 = Math.max(sx, px);
    const y1 = Math.max(sy, py);

    const writeValue: 0 | 1 = mode === 'subtract' ? 0 : 1;
    const fillEndOffset = x1 + 1;
    for (let y = y0; y <= y1; y++) {
      const row = y * this.width;
      mask.fill(writeValue, row + x0, row + fillEndOffset);
    }

    selectionManager.setFront(mask);
  }
}

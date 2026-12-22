import { fillLassoSelection } from '@sledge-pdm/engine';
import { createSignal } from 'solid-js';
import { project } from '~/engine';
import { logSystemWarn } from '~/features/log/service';
import { selectionManager } from '~/features/selection/SelectionManager';
import { SelectionBase } from '~/features/tools/behaviors/selection/SelectionBase';
import { ToolArgs } from '~/features/tools/behaviors/ToolBehavior';
import { getPresetOf } from '~/features/tools/ToolController';
import { LassoSelectionPresetConfig, TOOL_CATEGORIES } from '~/features/tools/ToolTypes';
import { SelectionEditMode } from '~/stores/editor/InteractStore';

const [lassoOutlineRev, setLassoOutlineRev] = createSignal(0);
export const getLassoOutlineRev = lassoOutlineRev;
const notifyLassoOutlineUpdated = () => setLassoOutlineRev((v) => v + 1);

export type LassoDisplayMode = 'fill' | 'outline';
export class LassoSelection extends SelectionBase {
  protected override perfSelectionKind = 'selection.lasso';
  readonly categoryId = TOOL_CATEGORIES.LASSO_SELECTION;
  previewFragment:
    | {
        partialMask: Uint8Array;
        x: number;
        y: number;
        width: number;
        height: number;
      }
    | undefined = undefined;
  private points: number[] = [];
  private lastUpdateTime = 0;
  private baseMaskSnapshot: Uint8Array | undefined;
  private scratchMask: Uint8Array | undefined;
  private canvasWidth = 0;
  private canvasHeight = 0;
  private readonly UPDATE_INTERVAL = 16; // 60fps相当

  getDisplayMode(_preset?: LassoSelectionPresetConfig): LassoDisplayMode {
    const { width, height } = project.canvas.size;
    if (width * height <= 1024 * 1024) return 'fill';

    return 'outline';
  }

  getPoints() {
    return this.points;
  }

  getPath(): string {
    if (this.points.length < 4) return '';

    let path = `M ${this.points[0]} ${this.points[1]}`;
    for (let i = 2; i < this.points.length; i += 2) {
      path += ` L ${this.points[i]} ${this.points[i + 1]}`;
    }
    if (this.points.length >= 6) {
      path += ' Z';
    }
    return path;
  }

  private calculateBoundingBox(points: number[], padding = 2): { x: number; y: number; width: number; height: number } {
    if (points.length < 2) {
      return { x: 0, y: 0, width: 1, height: 1 };
    }

    let minX = points[0];
    let maxX = points[0];
    let minY = points[1];
    let maxY = points[1];

    for (let i = 2; i < points.length; i += 2) {
      const x = points[i];
      const y = points[i + 1];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }

    const x = Math.floor(minX) - padding;
    const y = Math.floor(minY) - padding;
    const width = Math.ceil(maxX) - Math.floor(minX) + padding * 2;
    const height = Math.ceil(maxY) - Math.floor(minY) + padding * 2;

    return { x: Math.max(0, x), y: Math.max(0, y), width: Math.max(1, width), height: Math.max(1, height) };
  }

  private updatePartialMask(canvasW: number, canvasH: number, mode: 'nonzero' | 'evenodd'): void {
    if (!this.previewFragment || this.points.length < 6) return;

    const bbox = this.calculateBoundingBox(this.points);

    const clampedX = Math.max(0, Math.min(bbox.x, canvasW - 1));
    const clampedY = Math.max(0, Math.min(bbox.y, canvasH - 1));
    const clampedWidth = Math.min(bbox.width, canvasW - clampedX);
    const clampedHeight = Math.min(bbox.height, canvasH - clampedY);

    if (
      this.previewFragment.x !== clampedX ||
      this.previewFragment.y !== clampedY ||
      this.previewFragment.width !== clampedWidth ||
      this.previewFragment.height !== clampedHeight
    ) {
      this.previewFragment = {
        partialMask: new Uint8Array(clampedWidth * clampedHeight),
        x: clampedX,
        y: clampedY,
        width: clampedWidth,
        height: clampedHeight,
      };
    } else {
      this.previewFragment.partialMask.fill(0);
    }

    const localPoints = new Float32Array(this.points.length);
    for (let i = 0; i < this.points.length; i += 2) {
      localPoints[i] = this.points[i] - clampedX;
      localPoints[i + 1] = this.points[i + 1] - clampedY;
    }

    try {
      fillLassoSelection(this.previewFragment.partialMask, clampedWidth, clampedHeight, localPoints, mode);
    } catch (error) {
      logSystemWarn('Lasso selection fill call failed.', { label: 'LassoSelection', details: [error] });
    }
  }

  private applyPreviewToFront(mode: SelectionEditMode) {
    if (!this.previewFragment || !this.scratchMask) return;
    if (this.canvasWidth === 0 || this.canvasHeight === 0) return;

    const mask = this.scratchMask;
    if (mode !== 'replace' && this.baseMaskSnapshot) {
      mask.set(this.baseMaskSnapshot);
    } else {
      mask.fill(0);
    }

    const { partialMask, x, y, width, height } = this.previewFragment;
    const writeValue: 0 | 1 = mode === 'subtract' ? 0 : 1;
    for (let py = 0; py < height; py++) {
      const dstRow = (y + py) * this.canvasWidth + x;
      const srcRow = py * width;
      for (let px = 0; px < width; px++) {
        if (partialMask[srcRow + px] !== 0) {
          mask[dstRow + px] = writeValue;
        }
      }
    }

    selectionManager.setFront(mask);
  }

  protected onStartSelection(args: ToolArgs, mode: SelectionEditMode) {
    this.startPosition = args.position;
    const { width, height } = project.canvas.size;
    this.canvasWidth = width;
    this.canvasHeight = height;
    if (width === 0 || height === 0) return;

    const back = selectionManager.getBack();
    this.baseMaskSnapshot = back && back.length === width * height ? new Uint8Array(back) : undefined;
    this.scratchMask = new Uint8Array(width * height);

    this.points = [args.position.x, args.position.y];
    this.lastUpdateTime = performance.now();

    this.previewFragment = {
      partialMask: new Uint8Array(1),
      x: Math.floor(args.position.x),
      y: Math.floor(args.position.y),
      width: 1,
      height: 1,
    };

    const preset = getPresetOf(TOOL_CATEGORIES.LASSO_SELECTION, args.presetName ?? 'default') as LassoSelectionPresetConfig;
    const displayMode = this.getDisplayMode(preset);
    if (displayMode === 'fill') {
      this.applyPreviewToFront(mode);
    } else {
      notifyLassoOutlineUpdated();
    }
  }

  protected onMoveSelection(args: ToolArgs, mode: SelectionEditMode) {
    if (!this.previewFragment) return;

    const currentTime = performance.now();
    if (currentTime - this.lastUpdateTime < this.UPDATE_INTERVAL) {
      return;
    }
    this.lastUpdateTime = currentTime;

    const lastX = this.points[this.points.length - 2];
    const lastY = this.points[this.points.length - 1];
    const distance = Math.hypot(args.position.x - lastX, args.position.y - lastY);

    if (distance >= 1.0) {
      this.points.push(args.position.x, args.position.y);
    }

    const preset = getPresetOf(TOOL_CATEGORIES.LASSO_SELECTION, args.presetName ?? 'default') as LassoSelectionPresetConfig;
    const displayMode = this.getDisplayMode(preset);
    const fillMode = preset.fillMode ?? 'nonzero';
    if (displayMode === 'fill') {
      if (this.points.length >= 6) {
        const { width, height } = project.canvas.size;
        this.updatePartialMask(width, height, fillMode);
      }

      this.applyPreviewToFront(mode);
    } else {
      notifyLassoOutlineUpdated();
    }
  }

  protected onEndSelection(args: ToolArgs, mode: SelectionEditMode) {
    if (!this.previewFragment) return;

    if (this.points.length >= 6) {
      const startX = this.points[0];
      const startY = this.points[1];
      const lastX = this.points[this.points.length - 2];
      const lastY = this.points[this.points.length - 1];

      const distance = Math.hypot(startX - lastX, startY - lastY);
      if (distance > 2.0) {
        this.points.push(startX, startY);
      }

      const preset = getPresetOf(TOOL_CATEGORIES.LASSO_SELECTION, args.presetName ?? 'default') as LassoSelectionPresetConfig;
      const fillMode = preset.fillMode ?? 'nonzero';
      const { width, height } = project.canvas.size;
      this.updatePartialMask(width, height, fillMode);
    }

    this.points = [];
    notifyLassoOutlineUpdated();

    this.applyPreviewToFront(mode);
    selectionManager.commitFrontToBack({ label: 'selection change' });
    this.baseMaskSnapshot = undefined;
    this.scratchMask = undefined;
    this.previewFragment = undefined;
  }

  protected onCancelSelection(_args: ToolArgs, _mode: SelectionEditMode) {
    this.points = [];
    notifyLassoOutlineUpdated();
    selectionManager.clearFront();
    this.baseMaskSnapshot = undefined;
    this.scratchMask = undefined;
    this.previewFragment = undefined;
  }
}

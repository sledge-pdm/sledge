import { RGBA, Stroke, transparent, Vec2, type BrushShape, type BrushStyle } from '@sledge-pdm/engine';
import { Consts } from '~/Consts';
import { project, setActiveStroke } from '~/engine';
import { ToolArgs, ToolBehavior, ToolResult } from '~/features/tools/behaviors/ToolBehavior';
import { getPresetOf, updateToolPresetConfig } from '~/features/tools/ToolController';
import { DEFAULT_PRESET, PenPresetConfig, TOOL_CATEGORIES, ToolCategoryId } from '~/features/tools/ToolTypes';
import { toolStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';

export class PenTool implements ToolBehavior {
  allowRightClick = true;

  isShift: boolean = false;
  isCtrl: boolean = false;

  protected ERASER_MODE: boolean = false;
  manualEraserMode: boolean = false;

  private activeLayerId: string | undefined;
  private stroke: Stroke | null = null;
  private lastPosition: Vec2 | undefined = undefined;
  private startPositionRaw: Vec2 | undefined = undefined;

  onStart(args: ToolArgs): ToolResult {
    const presetName = args.presetName ?? DEFAULT_PRESET;
    const preset = getPresetOf(this.categoryId, presetName) as PenPresetConfig | undefined;
    const history: number[] = preset?.sizeHistory ?? [];
    if (preset?.size && !history.includes(preset.size)) {
      const newHistory = [preset.size, ...history].slice(0, Consts.maxSizeHistoryLength);
      updateToolPresetConfig(this.categoryId, presetName, 'sizeHistory', newHistory);
    }

    if (!project.layers.get(args.layerId)) {
      this.resetStrokeState();
      return { shouldUpdate: false };
    }

    this.isCtrl = args.event?.ctrlKey ?? false;
    this.isShift = args.event?.shiftKey ?? false;
    this.startPositionRaw = args.rawPosition;
    this.activeLayerId = args.layerId;
    const buttons = args.event?.buttons;
    this.manualEraserMode = buttons ? (buttons & 2) !== 0 : false;

    const style = this.buildStyle(preset, args.color);
    const selectionMask = toolStore.selectionLimitMode === 'none' ? null : project.selection.getSurface();
    const stroke = new Stroke({
      layerId: args.layerId,
      style,
      canvasSize: project.canvas.size,
      selectionMask,
    });
    stroke.stampPoint(args.rawPosition);
    this.stroke = stroke;
    setActiveStroke(stroke);
    this.lastPosition = { x: args.rawPosition.x, y: args.rawPosition.y };

    return { shouldUpdate: true };
  }

  onMove(args: ToolArgs): ToolResult {
    if (!globalConfig.editor.useRawMove) return this.handleDraw(args);
    return { shouldUpdate: false };
  }

  onRawMove(args: ToolArgs): ToolResult {
    if (globalConfig.editor.useRawMove) return this.handleDraw(args);
    return { shouldUpdate: false };
  }

  handleDraw(args: ToolArgs): ToolResult {
    if (!this.activeLayerId || !this.stroke) return { shouldUpdate: false };

    const position = this.isSnapMode() && this.startPositionRaw ? this.snapToAngle(args.rawPosition, this.startPositionRaw) : args.rawPosition;

    if (this.isShift && this.startPositionRaw) {
      this.stroke.reset();
      this.stroke.stampSegment(this.startPositionRaw, position);
    } else if (this.lastPosition) {
      this.stroke.stampSegment(this.lastPosition, position);
    } else {
      this.stroke.stampPoint(position);
    }

    this.lastPosition = { x: position.x, y: position.y };
    return { shouldUpdate: true };
  }

  protected categoryId: ToolCategoryId = TOOL_CATEGORIES.PEN;

  private SNAP_ANGLE = Math.PI / 12;

  private snapToAngle(current: Vec2, start: Vec2): Vec2 {
    const dx = current.x - start.x;
    const dy = current.y - start.y;
    const angle = Math.atan2(dy, dx);
    const snapAngle = Math.round(angle / this.SNAP_ANGLE) * this.SNAP_ANGLE;
    const distance = Math.hypot(dx, dy);

    return {
      x: Math.round(start.x + Math.cos(snapAngle) * distance),
      y: Math.round(start.y + Math.sin(snapAngle) * distance),
    };
  }

  onEnd(args: ToolArgs): ToolResult {
    if (!this.activeLayerId || !this.stroke) {
      this.resetStrokeState();
      return { shouldUpdate: false };
    }

    const stroke = this.stroke;
    const layerId = this.activeLayerId;
    const endPosition = this.isSnapMode() && this.startPositionRaw ? this.snapToAngle(args.rawPosition, this.startPositionRaw) : args.rawPosition;

    if (this.isShift && this.startPositionRaw) {
      stroke.reset();
      stroke.stampSegment(this.startPositionRaw, endPosition);
    } else if (this.lastPosition) {
      stroke.stampSegment(this.lastPosition, endPosition);
    } else {
      stroke.stampPoint(endPosition);
    }

    const isEraser = this.isEraserMode();
    const label = isEraser ? 'eraser' : 'pen';
    const actionKind = isEraser ? 'eraser' : 'stroke';

    setActiveStroke(null);
    const layer = project.layers.get(layerId);
    if (layer && stroke.hasMask()) {
      const patch = stroke.createPatch(project.tiles, layer.surface);
      project.layers.applyPatch(patch, { label, actionKind });
    }
    this.resetStrokeState();

    return { shouldUpdate: true };
  }

  onCancel(_args: ToolArgs): ToolResult {
    setActiveStroke(null);
    this.resetStrokeState();
    return { shouldUpdate: true };
  }

  private isSnapMode(): boolean {
    return !!(this.isShift && this.isCtrl);
  }

  private isEraserMode(): boolean {
    return this.ERASER_MODE || this.manualEraserMode;
  }

  private buildStyle(preset: PenPresetConfig | undefined, color: RGBA): BrushStyle {
    const shape: BrushShape = preset?.shape === 'square' ? 'square' : 'circle';
    const size = preset?.size ?? 1;
    const opacity = (preset?.opacity ?? 100) / 100;
    const finalColor = this.isEraserMode() ? transparent : color;
    return {
      shape,
      color: finalColor,
      size,
      opacity,
    };
  }

  private resetStrokeState() {
    this.isShift = false;
    this.isCtrl = false;
    this.startPositionRaw = undefined;
    this.activeLayerId = undefined;
    this.stroke = null;
    this.lastPosition = undefined;
    this.manualEraserMode = false;
  }
}

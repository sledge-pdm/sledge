import { RGBA, Stroke, transparent, Vec2, type BrushShape, type BrushStyle } from '@sledge-pdm/engine';
import { Consts } from '~/Consts';
import { project, setActiveStroke } from '~/engine';
import { perfCollector, round2, type PerfOpHandle } from '~/features/perf';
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
  private perfOp: PerfOpHandle | null = null;
  private perfEventCount = 0;
  private perfStrokeLengthPx = 0;
  private perfMaxStepPx = 0;
  private perfFirstEventMs = 0;
  private perfLastEventMs = 0;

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

    if (this.perfOp) {
      this.perfOp.end('cancelled');
      this.perfOp = null;
    }

    this.perfOp = perfCollector.beginOp({
      kind: 'draw.stroke',
      category: 'draw',
      mode: 'continuous',
      params: {
        tool: this.isEraserMode() ? 'eraser' : 'pen',
        brushSize: style.size,
        brushShape: style.shape,
        opacity: style.opacity,
        pointerType: args.event?.pointerType ?? 'unknown',
        useRawMove: globalConfig.editor.useRawMove,
        hasSelectionMask: selectionMask !== null,
      },
    });
    if (this.perfOp) {
      const evMs = performance.now();
      this.perfEventCount = 1;
      this.perfStrokeLengthPx = 0;
      this.perfMaxStepPx = 0;
      this.perfFirstEventMs = evMs;
      this.perfLastEventMs = evMs;
    }

    const tStamp0 = this.perfOp ? performance.now() : 0;
    stroke.stampPoint(args.rawPosition);
    if (this.perfOp) {
      const stampMs = performance.now() - tStamp0;
      perfCollector.recordStampTiming(stampMs);
      this.perfOp.addPhase('stamp', stampMs);
    }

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

    if (this.perfOp) {
      this.perfEventCount++;
      this.perfLastEventMs = performance.now();
      if (this.lastPosition) {
        const step = Math.hypot(position.x - this.lastPosition.x, position.y - this.lastPosition.y);
        this.perfStrokeLengthPx += step;
        if (step > this.perfMaxStepPx) this.perfMaxStepPx = step;
      }
    }

    const tStamp0 = this.perfOp ? performance.now() : 0;
    if (this.isShift && this.startPositionRaw) {
      this.stroke.reset();
      this.stroke.stampSegment(this.startPositionRaw, position);
    } else if (this.lastPosition) {
      this.stroke.stampSegment(this.lastPosition, position);
    } else {
      this.stroke.stampPoint(position);
    }
    if (this.perfOp) {
      const stampMs = performance.now() - tStamp0;
      perfCollector.recordStampTiming(stampMs);
      this.perfOp.addPhase('stamp', stampMs);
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
    const perfOp = this.perfOp;
    const endPosition = this.isSnapMode() && this.startPositionRaw ? this.snapToAngle(args.rawPosition, this.startPositionRaw) : args.rawPosition;

    if (perfOp) {
      this.perfEventCount++;
      this.perfLastEventMs = performance.now();
      if (this.lastPosition) {
        const step = Math.hypot(endPosition.x - this.lastPosition.x, endPosition.y - this.lastPosition.y);
        this.perfStrokeLengthPx += step;
        if (step > this.perfMaxStepPx) this.perfMaxStepPx = step;
      }
    }

    const tStamp0 = perfOp ? performance.now() : 0;
    if (this.isShift && this.startPositionRaw) {
      stroke.reset();
      stroke.stampSegment(this.startPositionRaw, endPosition);
    } else if (this.lastPosition) {
      stroke.stampSegment(this.lastPosition, endPosition);
    } else {
      stroke.stampPoint(endPosition);
    }
    if (perfOp) {
      const stampMs = performance.now() - tStamp0;
      perfCollector.recordStampTiming(stampMs);
      perfOp.addPhase('stamp', stampMs);
    }

    const isEraser = this.isEraserMode();
    const label = isEraser ? 'eraser' : 'pen';
    const actionKind = isEraser ? 'eraser' : 'stroke';

    setActiveStroke(null);
    const layer = project.layers.get(layerId);
    if (layer && stroke.hasMask()) {
      const tPatch0 = perfOp ? performance.now() : 0;
      const patch = stroke.createPatch(project.tiles, layer.surface);
      if (perfOp) perfOp.addPhase('commitPatch', performance.now() - tPatch0);

      const tApply0 = perfOp ? performance.now() : 0;
      project.layers.applyPatch(patch, { label, actionKind });
      if (perfOp) perfOp.addPhase('commitApply', performance.now() - tApply0);
    }

    if (perfOp) {
      const moveCount = Math.max(0, this.perfEventCount - 1);
      const elapsedSec = Math.max(0.001, (this.perfLastEventMs - this.perfFirstEventMs) / 1000);
      perfOp.setParams({
        eventCount: this.perfEventCount,
        strokeLengthPx: round2(this.perfStrokeLengthPx),
        avgStepPx: moveCount > 0 ? round2(this.perfStrokeLengthPx / moveCount) : 0,
        maxStepPx: round2(this.perfMaxStepPx),
        inputRateHz: moveCount > 0 ? round2(moveCount / elapsedSec) : 0,
        touchedTiles: stroke.getMaskTiles().size,
      });
      perfOp.end('completed');
    }

    this.resetStrokeState();

    return { shouldUpdate: true };
  }

  onCancel(_args: ToolArgs): ToolResult {
    if (this.perfOp) {
      this.perfOp.setParams({
        eventCount: this.perfEventCount,
        touchedTiles: this.stroke?.getMaskTiles().size ?? 0,
      });
      this.perfOp.end('cancelled');
    }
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
    this.perfOp = null;
    this.perfEventCount = 0;
    this.perfStrokeLengthPx = 0;
    this.perfMaxStepPx = 0;
    this.perfFirstEventMs = 0;
    this.perfLastEventMs = 0;
  }
}

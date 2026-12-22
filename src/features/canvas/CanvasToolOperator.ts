import { Vec2 } from '@sledge-pdm/engine';
import { VERBOSE_LOG_ENABLED } from '~/Consts';
import { currentColor } from '~/features/color';
import { findLayerById } from '~/features/layer';
import { logSystemInfo, logUserError } from '~/features/log/service';
import { ToolArgs, ToolResult } from '~/features/tools/behaviors/ToolBehavior';
import {
  getPrevActiveToolCategoryId,
  getSelectedPresetName,
  isToolAllowedInCurrentLayer,
  setActiveToolCategory,
} from '~/features/tools/ToolController';
import { ToolCategory } from '~/features/tools/ToolTypes';
import { interactStore, setInteractStore } from '~/stores/EditorStores';
import { requestCanvasRender } from '~/webgl/service';

export enum DrawState {
  start,
  move,
  rawmove,
  end,
  cancel,
}

const LOG_LABEL = 'CanvasToolOperator';
const logDebug = (message: string, ...details: unknown[]) =>
  logSystemInfo(message, { label: LOG_LABEL, details: details.length ? details : undefined, debugOnly: true });

export default class CanvasToolOperator {
  constructor(private readonly getLayerIdToDraw: () => string) {}

  getRoundedPosition(position: Vec2): Vec2 {
    return {
      x: Math.floor(position.x),
      y: Math.floor(position.y),
    };
  }

  public handleDraw(state: DrawState, originalEvent: PointerEvent, toolCategory: ToolCategory, position: Vec2): boolean {
    const layer = findLayerById(this.getLayerIdToDraw());
    if (!layer) return false;

    const rawPosition = position;
    position = this.getRoundedPosition(position);

    if (!toolCategory.behavior.allowRightClick && originalEvent.buttons === 2) return false;

    if (!isToolAllowedInCurrentLayer(toolCategory)) {
      if (interactStore.isPointerOnCanvas) {
        logUserError('Layer is inactive.', {
          label: LOG_LABEL,
          duration: 1000,
        });
      }
      return false;
    }

    const toolArgs: ToolArgs = {
      layerId: layer.id,
      rawPosition,
      position,
      presetName: getSelectedPresetName(toolCategory.id),
      color: currentColor(),
      event: originalEvent,
    };
    const result = this.useTool(state, toolCategory, toolArgs);

    if (result) {
      if (state === DrawState.start || state === DrawState.end) {
        setInteractStore('placementPosition', position);
      }

      if (result.shouldUpdate) {
        requestCanvasRender('CanvasToolOperator (action: ' + DrawState[state] + ')');
      }

      if (result.shouldReturnToPrevTool) {
        const prevTool = getPrevActiveToolCategoryId();
        if (prevTool) setActiveToolCategory(prevTool);
      }
    }
    return !!result;
  }

  private useTool(state: DrawState, tool: ToolCategory, toolArgs: ToolArgs) {
    let toolResult: ToolResult | undefined = undefined;
    const start = VERBOSE_LOG_ENABLED ? performance.now() : 0;
    switch (state) {
      case DrawState.start:
        toolResult = tool.behavior.onStart(toolArgs);
        break;
      case DrawState.move:
        toolResult = tool.behavior.onMove(toolArgs);
        break;
      case DrawState.rawmove:
        toolResult = tool.behavior.onRawMove?.(toolArgs);
        break;
      case DrawState.end:
        toolResult = tool.behavior.onEnd(toolArgs);
        break;
      case DrawState.cancel:
        toolResult = tool.behavior.onCancel?.(toolArgs);
        break;
    }
    if (VERBOSE_LOG_ENABLED) {
      logDebug(`${tool.name} ${DrawState[state]} executed in ${performance.now() - start} ms: ${toolResult}`);
    }
    return toolResult;
  }
}

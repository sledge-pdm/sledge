import { isTransparent, RGBA, RGBAToHex, transparent } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { currentColor, registerColorChange, setCurrentColor } from '~/features/color';
import { logUserInfo } from '~/features/log/service';
import {
  completeColorSelectionPipette,
  getColorSelectionPreviewColor,
  isColorSelectionPipetteActive,
  shouldRestoreToolAfterColorSelectionPipette,
} from '~/features/selection/color_selection';
import { ToolArgs, ToolBehavior, ToolResult } from '~/features/tools/behaviors/ToolBehavior';
import { interactStore } from '~/stores/EditorStores';

export class PipetteTool implements ToolBehavior {
  isInstantTool = true;

  private color: RGBA = transparent;

  private sampleColor(args: ToolArgs): RGBA | undefined {
    if (!interactStore.isPointerOnCanvas) return undefined;
    if (isColorSelectionPipetteActive()) {
      return getColorSelectionPreviewColor(args.position.x, args.position.y);
    }
    return project.layers.readPixel(args.layerId, args.position.x, args.position.y);
  }

  onStart(args: ToolArgs): ToolResult {
    this.color = transparent;
    const color = this.sampleColor(args);
    if (color !== undefined) this.color = color;

    return {
      shouldUpdate: false,
    };
  }

  onMove(args: ToolArgs): ToolResult {
    const color = this.sampleColor(args);
    if (color !== undefined) this.color = color;

    return {
      shouldUpdate: false,
    };
  }

  onEnd(args: ToolArgs): ToolResult {
    if (isColorSelectionPipetteActive()) {
      const sampled = !isTransparent(this.color) ? ([this.color[0], this.color[1], this.color[2], this.color[3]] as RGBA) : undefined;
      const keepPipetteActive = !!args.event?.shiftKey;
      const shouldReturnToPrevTool = !keepPipetteActive && shouldRestoreToolAfterColorSelectionPipette();
      completeColorSelectionPipette(sampled, { keepPipetteActive });
      return {
        shouldUpdate: false,
        shouldReturnToPrevTool,
      };
    }

    if (!isTransparent(this.color)) {
      const sampledColor: RGBA = [this.color[0], this.color[1], this.color[2], this.color[3]];
      registerColorChange(currentColor(), sampledColor);
      setCurrentColor(sampledColor);
      const includeAlpha = sampledColor[3] !== 255;
      const hex = RGBAToHex(sampledColor, { excludeAlpha: !includeAlpha });
      logUserInfo(`Pipette #${hex}`);
    }

    return {
      shouldUpdate: false,
      shouldReturnToPrevTool: !args.event?.shiftKey,
    };
  }

  onCancel(_args: ToolArgs): ToolResult {
    if (isColorSelectionPipetteActive()) {
      const shouldReturnToPrevTool = shouldRestoreToolAfterColorSelectionPipette();
      completeColorSelectionPipette(undefined, { keepPipetteActive: false });
      return {
        shouldUpdate: false,
        shouldReturnToPrevTool,
      };
    }

    return {
      shouldUpdate: false,
      shouldReturnToPrevTool: true,
    };
  }
}

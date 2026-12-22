import { computeMaskBounds, Vec2 } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { logUserInfo } from '~/features/log/service';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { selectionManager } from '~/features/selection/SelectionManager';
import { extractMaskedRgbaFromSurface } from '~/features/selection/selectionBuffer';
import { ToolArgs, ToolBehavior, ToolResult } from '~/features/tools/behaviors/ToolBehavior';

export class MoveTool implements ToolBehavior {
  private startOffset: Vec2 = { x: 0, y: 0 };
  private startPosition: Vec2 = { x: 0, y: 0 };

  onStart(args: ToolArgs): ToolResult {
    if (!floatingMoveManager.isMoving()) {
      this.startMove();
    }

    this.startOffset = floatingMoveManager.getOffset() ?? { x: 0, y: 0 };
    this.startPosition = args.position;

    return { shouldUpdate: false };
  }

  onMove(args: ToolArgs): ToolResult {
    if (!floatingMoveManager.isMoving()) {
      return { shouldUpdate: false };
    }

    const offsetFromStartX = args.position.x - this.startPosition.x;
    const offsetFromStartY = args.position.y - this.startPosition.y;

    if (offsetFromStartX === 0 && offsetFromStartY === 0) {
      return { shouldUpdate: false };
    }

    const offset = { x: this.startOffset.x + offsetFromStartX, y: this.startOffset.y + offsetFromStartY };
    floatingMoveManager.moveTo(offset);

    return { shouldUpdate: false };
  }

  onEnd(_args: ToolArgs): ToolResult {
    if (floatingMoveManager.isMoving()) {
      logUserInfo('Move tool drag finished. Commit or cancel to apply the change.');
    } else {
      logUserInfo('Move tool finished with no active selection.');
    }

    return { shouldUpdate: false };
  }

  private startMove() {
    const layerId = project.layers.activeId;
    const canvasSize = project.canvas.size;
    const layer = layerId ? project.layers.get(layerId) : undefined;
    if (!layerId || !layer || !canvasSize.width || !canvasSize.height) return;

    const back = selectionManager.getBack();
    if (back) {
      const bbox = project.selection.getBounds() ?? computeMaskBounds(back, canvasSize.width, canvasSize.height);
      if (!bbox) return;
      const liftedMask = new Uint8Array(back);
      const buffer = extractMaskedRgbaFromSurface(project.tiles, layer.surface, canvasSize, liftedMask, bbox);
      selectionManager.clearAll();
      floatingMoveManager.startMove({
        targetLayerId: layerId,
        buffer,
        width: bbox.width,
        height: bbox.height,
        origin: { x: bbox.x, y: bbox.y },
        offset: { x: 0, y: 0 },
        liftedMask,
      });
      return;
    }

    const fullRect = { x: 0, y: 0, width: canvasSize.width, height: canvasSize.height };
    const buffer = extractMaskedRgbaFromSurface(project.tiles, layer.surface, canvasSize, null, fullRect);
    const liftedMask = new Uint8Array(canvasSize.width * canvasSize.height).fill(1);
    floatingMoveManager.startMove({
      targetLayerId: layerId,
      buffer,
      width: canvasSize.width,
      height: canvasSize.height,
      origin: { x: 0, y: 0 },
      offset: { x: 0, y: 0 },
      liftedMask,
    });
  }
}

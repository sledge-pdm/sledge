import { fillMaskArea, RGBA, scanlineFloodFill, scanlineFloodFillWithMask, Vec2 } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { logUserInfo } from '~/features/log';
import { selectionManager } from '~/features/selection/SelectionManager';
import { ToolArgs, ToolBehavior, ToolResult } from '~/features/tools/behaviors/ToolBehavior';
import { getPresetOf } from '~/features/tools/ToolController';
import { FillPresetConfig } from '~/features/tools/ToolTypes';
import { interactStore } from '~/stores/EditorStores';

export interface FillProps {
  layerId: string;
  color: RGBA;
  position: Vec2;
  threshold?: number;
}
export interface Fill {
  fill: (props: FillProps) => void;
}

export class FillTool implements ToolBehavior {
  onStart({ position, color, presetName, layerId }: ToolArgs): ToolResult {
    if (!interactStore.isPointerOnCanvas) {
      return { shouldUpdate: false };
    }
    if (!project.layers.get(layerId)) {
      return { shouldUpdate: false };
    }
    const startTime = Date.now();

    const preset = presetName ? (getPresetOf('fill', presetName) as FillPresetConfig) : undefined;
    if (!preset) return { shouldUpdate: false };
    const threshold = preset.threshold ?? 0;

    const selectionFillMode = preset.selectionFillMode ?? 'inside';
    if (!selectionManager.hasSelection() || selectionFillMode === 'ignore') {
      fill({
        layerId,
        startX: position.x,
        startY: position.y,
        color,
        threshold,
      });
    } else {
      const selectionMask = selectionManager.getSelection();
      if (!selectionMask) return { shouldUpdate: false };
      if (selectionFillMode === 'inside') {
        fill({
          layerId,
          startX: position.x,
          startY: position.y,
          color,
          threshold,
          mask: {
            buffer: selectionMask.getMask(),
            mode: 'inside',
          },
        });
      } else {
        fillArea({
          layerId,
          mask: selectionMask.getMask(),
          color,
        });
      }
    }

    const endTime = Date.now();
    logUserInfo(`Flood Fill done. (in ${endTime - startTime} ms)`);

    return { shouldUpdate: true };
  }

  onMove(_args: ToolArgs): ToolResult {
    return { shouldUpdate: false };
  }

  onEnd(_args: ToolArgs): ToolResult {
    return { shouldUpdate: false };
  }
}

function fill(args: {
  layerId: string;
  startX: number;
  startY: number;
  color: RGBA;
  threshold: number;
  mask?: {
    buffer: Uint8Array;
    mode: 'inside' | 'outside' | 'none';
  };
}) {
  const { layerId, startX, startY, color, threshold, mask } = args;
  const { width, height } = project.canvas.size;
  const rgba = project.layers.readRgba(layerId);
  const buf = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  const before = new Uint8Array(buf);

  let result = false;
  if (mask) {
    result = scanlineFloodFillWithMask(buf, width, height, startX, startY, color, threshold ?? 0, mask.buffer, mask.mode);
  } else {
    result = scanlineFloodFill(buf, width, height, startX, startY, color, threshold ?? 0);
  }

  if (result) {
    project.layers.replaceRgba(layerId, buf, {
      register: true,
      label: 'fill',
      actionKind: 'fill',
      beforeRgba: before,
    });
  }
}

function fillArea(args: { layerId: string; color: RGBA; mask: Uint8Array }) {
  const { layerId, color, mask } = args;
  const rgba = project.layers.readRgba(layerId);
  const buf = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  const before = new Uint8Array(buf);
  const result = fillMaskArea(buf, mask, color);

  if (result) {
    project.layers.replaceRgba(layerId, buf, {
      register: true,
      label: 'fill',
      actionKind: 'fill',
      beforeRgba: before,
    });
  }
}

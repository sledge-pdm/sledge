import {
  isRgbaTileTransparent,
  parseTileKey,
  RGBA,
  scanlineFloodFill,
  scanlineFloodFillWithMask,
  TILE_RGBA_BYTES,
  TILE_SIZE,
  type TileKey,
} from '@sledge-pdm/engine';
import { project } from '~/engine';
import { logUserInfo } from '~/features/log';
import { perfCollector, type PerfOpHandle } from '~/features/perf';
import { selectionManager } from '~/features/selection/SelectionManager';
import { ToolArgs, ToolBehavior, ToolResult } from '~/features/tools/behaviors/ToolBehavior';
import { getPresetOf } from '~/features/tools/ToolController';
import { FillPresetConfig } from '~/features/tools/ToolTypes';
import { interactStore } from '~/stores/EditorStores';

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
    const hasSelectionMask = selectionManager.hasSelection() && selectionFillMode !== 'ignore';
    perfCollector.measureOpSync(
      {
        kind: 'draw.fill',
        category: 'draw',
        mode: 'oneshot',
        params: {
          threshold,
          selectionFillMode,
          hasSelectionMask,
        },
      },
      (op) => {
        if (!hasSelectionMask) {
          fill(
            {
              layerId,
              startX: position.x,
              startY: position.y,
              color,
              threshold,
            },
            op
          );
        } else if (selectionFillMode === 'inside') {
          const selectionMask = selectionManager.getSelection();
          if (!selectionMask) return;
          fill(
            {
              layerId,
              startX: position.x,
              startY: position.y,
              color,
              threshold,
              mask: {
                buffer: selectionMask,
                mode: 'inside',
              },
            },
            op
          );
        } else {
          fillArea({ layerId, color }, op);
        }
      }
    );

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

function fill(
  args: {
    layerId: string;
    startX: number;
    startY: number;
    color: RGBA;
    threshold: number;
    mask?: {
      buffer: Uint8Array;
      mode: 'inside' | 'outside' | 'none';
    };
  },
  op?: PerfOpHandle | null
) {
  const { layerId, startX, startY, color, threshold, mask } = args;
  const { width, height } = project.canvas.size;
  const tRead0 = op ? performance.now() : 0;
  const rgba = project.layers.readRgba(layerId);
  const buf = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  const before = new Uint8Array(buf);
  if (op) op.addPhase('readRgba', performance.now() - tRead0);

  const tFill0 = op ? performance.now() : 0;
  let result = false;
  if (mask) {
    result = scanlineFloodFillWithMask(buf, width, height, startX, startY, color, threshold ?? 0, mask.buffer, mask.mode);
  } else {
    result = scanlineFloodFill(buf, width, height, startX, startY, color, threshold ?? 0);
  }
  if (op) op.addPhase('fill', performance.now() - tFill0);

  if (result) {
    const tApply0 = op ? performance.now() : 0;
    project.layers.replaceRgba(layerId, buf, {
      register: true,
      label: 'fill',
      actionKind: 'fill',
      beforeRgba: before,
    });
    if (op) op.addPhase('applyPatch', performance.now() - tApply0);
  }
}

function fillArea(args: { layerId: string; color: RGBA }, op?: PerfOpHandle | null) {
  const { layerId, color } = args;
  const layer = project.layers.get(layerId);
  const selectionSurface = project.selection.getSurface();
  if (!layer || !selectionSurface || selectionSurface.tiles.size === 0) return;

  const { width, height } = project.canvas.size;
  const [cr, cg, cb, ca] = color;
  const outTiles = new Map<TileKey, Uint8Array | null>();

  const tFill0 = op ? performance.now() : 0;
  for (const [key, selTileId] of selectionSurface.tiles) {
    const selRaw = project.tiles.getRawTile(selTileId);
    if (!selRaw) continue;

    const { tx, ty } = parseTileKey(key);
    const validW = Math.min(TILE_SIZE, width - tx * TILE_SIZE);
    const validH = Math.min(TILE_SIZE, height - ty * TILE_SIZE);
    if (validW <= 0 || validH <= 0) continue;

    const baseTileId = layer.surface.tiles.get(key);
    const baseRaw = baseTileId ? project.tiles.getRawTile(baseTileId) : undefined;
    const dst = baseRaw ? new Uint8Array(baseRaw) : new Uint8Array(TILE_RGBA_BYTES);

    let changed = false;
    for (let ly = 0; ly < validH; ly++) {
      const mRow = ly * TILE_SIZE;
      const pRow = mRow * 4;
      for (let lx = 0; lx < validW; lx++) {
        if (selRaw[mRow + lx] === 0) continue;
        const o = pRow + lx * 4;
        if (dst[o] !== cr || dst[o + 1] !== cg || dst[o + 2] !== cb || dst[o + 3] !== ca) {
          dst[o] = cr;
          dst[o + 1] = cg;
          dst[o + 2] = cb;
          dst[o + 3] = ca;
          changed = true;
        }
      }
    }

    if (changed) {
      outTiles.set(key, isRgbaTileTransparent(dst) ? null : dst);
    }
  }
  if (op) op.addPhase('fill', performance.now() - tFill0);

  if (outTiles.size > 0) {
    const tApply0 = op ? performance.now() : 0;
    project.layers.applyPatch(
      {
        kind: 'layerPatch',
        layerId,
        tiles: outTiles,
        revision: 0,
      },
      {
        register: true,
        label: 'fill',
        actionKind: 'fill',
      }
    );
    if (op) op.addPhase('applyPatch', performance.now() - tApply0);
  }
}

import { maskToSvgPath } from '@sledge-pdm/engine';
import { color } from '@sledge-pdm/ui';
import { Component, createEffect, createMemo, createSignal, JSX, onCleanup, onMount, Show } from 'solid-js';
import { canvasSize, project } from '~/engine';
import { perfCollector } from '~/features/perf';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { selectionManager, SelectionUpdateType } from '~/features/selection/SelectionManager';
import {
  getActiveToolCategoryId,
  getCurrentPresetConfig,
  getPresetOf,
  getSelectedPresetName,
  getToolCategory,
  isToolAllowedInCurrentLayer,
} from '~/features/tools/ToolController';
import { DEFAULT_PRESET, LassoSelectionPresetConfig, TOOL_CATEGORIES } from '~/features/tools/ToolTypes';
import { previewMaskManager, PreviewShape } from '~/features/tools/behaviors/draw/PreviewMaskManager';
import { getLassoOutlineRev, LassoDisplayMode, LassoSelection } from '~/features/tools/behaviors/selection/lasso/LassoSelection';
import rawAreaPattern from '~/patterns/SelectionAreaPattern.svg?raw';
import { interactStore, toolStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';
import '~/styles/selection_animations.css';
import { PathCmdList } from '~/types/PathCommand';

// raw SVG 文字列から最初の <path .../> だけを抽出（self-closing想定）。失敗時は全体を返す。
const extractFirstPath = (svg: string) => {
  const m = svg.match(/<path[\s\S]*?>/i); // self-closing or standard 最短
  return m ? m[0] : svg;
};
const areaPatternPath = extractFirstPath(rawAreaPattern);

const CanvasOverlaySVG: Component = () => {
  // 論理キャンバスサイズ (ズーム非適用)
  const logicalWidth = () => canvasSize().width;
  const logicalHeight = () => canvasSize().height;

  const [penOutlinePath, setPenOutlinePath] = createSignal('');
  const [penOutlineTransform, setPenOutlineTransform] = createSignal('');
  const [penOutlineVisible, setPenOutlineVisible] = createSignal(false);
  const [cachedLocalPath, setCachedLocalPath] = createSignal<PathCmdList | undefined>(undefined);
  const [cachedPreview, setCachedPreview] = createSignal<PreviewShape | undefined>(undefined);
  const borderDash = 6;
  const [selectionPath, setSelectionPath] = createSignal<PathCmdList>(new PathCmdList([]));
  const [selectionOffset, setSelectionOffset] = createSignal({ x: 0, y: 0 });
  const [floatingAreaPath, setFloatingAreaPath] = createSignal<PathCmdList>(new PathCmdList([]));
  const [floatingOffset, setFloatingOffset] = createSignal({ x: 0, y: 0 });

  let cachedSelectionVersion = -1;
  let cachedSelectionSizeKey = '';
  let cachedFloatingMaskRef: Uint8Array | undefined;
  let cachedFloatingSizeKey = '';

  let selectionDirty = false;
  let floatingAreaDirty = false;
  let overlayRafId = 0;

  const scheduleOverlayUpdate = () => {
    if (overlayRafId !== 0) return;
    overlayRafId = requestAnimationFrame(() => {
      overlayRafId = 0;
      if (selectionDirty) {
        selectionDirty = false;
        updateSelectionOutline();
      }
      if (floatingAreaDirty) {
        floatingAreaDirty = false;
        updateFloatingAreaOutline();
      }
    });
  };

  const [lassoDisplayMode, setLassoDisplayMode] = createSignal<LassoDisplayMode>('fill');
  const [lassoFillMode, setLassoFillMode] = createSignal<'nonzero' | 'evenodd'>('nonzero');
  const [lassoOutlinePath, setLassoOutlinePath] = createSignal('');

  const [patternOffset, setPatternOffset] = createSignal(0);
  const hasAnimatedOverlay = createMemo(() => selectionPath().getList().length > 0 || floatingAreaPath().getList().length > 0);

  createEffect(() => {
    if (!hasAnimatedOverlay()) return;
    const id = setInterval(() => {
      setPatternOffset((prev) => (prev + 0.3) % 16);
    }, 30);
    onCleanup(() => clearInterval(id));
  });

  const onSelectionUpdate = (_e: { type: SelectionUpdateType }) => {
    selectionDirty = true;
    scheduleOverlayUpdate();
  };
  const updateSelectionOutline = () => {
    const { width, height } = project.canvas.size;
    const mask = selectionManager.getSelection();
    const offset = selectionManager.getOffset();
    setSelectionOffset({ x: offset.x, y: offset.y });
    if (!mask) {
      cachedSelectionVersion = -1;
      cachedSelectionSizeKey = '';
      setSelectionPath(new PathCmdList([]));
      return;
    }
    const version = selectionManager.getMaskVersion();
    const sizeKey = `${width}x${height}`;
    if (version === cachedSelectionVersion && sizeKey === cachedSelectionSizeKey) {
      return;
    }
    cachedSelectionVersion = version;
    cachedSelectionSizeKey = sizeKey;
    const pathString = maskToSvgPath(mask, width, height, 0, 0);
    setSelectionPath(PathCmdList.parse(pathString));
  };

  const onFloatingAreaUpdate = () => {
    floatingAreaDirty = true;
    scheduleOverlayUpdate();
  };
  const updateFloatingAreaOutline = () => {
    const { width, height } = project.canvas.size;
    const mask = floatingMoveManager.getFloatingMask();
    const offset = floatingMoveManager.getOffset() ?? { x: 0, y: 0 };
    setFloatingOffset({ x: offset.x, y: offset.y });
    if (!mask) {
      cachedFloatingMaskRef = undefined;
      cachedFloatingSizeKey = '';
      setFloatingAreaPath(new PathCmdList([]));
      return;
    }
    const sizeKey = `${width}x${height}`;
    if (mask === cachedFloatingMaskRef && sizeKey === cachedFloatingSizeKey) {
      return;
    }
    cachedFloatingMaskRef = mask;
    cachedFloatingSizeKey = sizeKey;
    const pathString = maskToSvgPath(mask, width, height, 0, 0);
    setFloatingAreaPath(PathCmdList.parse(pathString));
  };

  createEffect(() => {
    getLassoOutlineRev();
    if (toolStore.activeToolCategory !== TOOL_CATEGORIES.LASSO_SELECTION) {
      setLassoOutlinePath('');
      return;
    }
    const lassoTool = getToolCategory(TOOL_CATEGORIES.LASSO_SELECTION).behavior as LassoSelection;
    const preset = getPresetOf(
      TOOL_CATEGORIES.LASSO_SELECTION,
      getSelectedPresetName(TOOL_CATEGORIES.LASSO_SELECTION) ?? DEFAULT_PRESET
    ) as LassoSelectionPresetConfig;
    const displayMode = lassoTool.getDisplayMode(preset);
    setLassoFillMode(preset.fillMode ?? 'nonzero');
    setLassoDisplayMode(displayMode);
    if (displayMode === 'fill') {
      setLassoOutlinePath('');
      return;
    }
    setLassoOutlinePath(lassoTool.getPath());
  });

  let selectionUnsubscribe: (() => void) | undefined;
  let floatingMoveUnsubscribe: (() => void) | undefined;

  onMount(() => {
    selectionUnsubscribe = selectionManager.subscribe(onSelectionUpdate);
    floatingMoveUnsubscribe = floatingMoveManager.subscribe(onFloatingAreaUpdate);
    selectionDirty = true;
    scheduleOverlayUpdate();
  });

  onCleanup(() => {
    selectionUnsubscribe?.();
    floatingMoveUnsubscribe?.();
    if (overlayRafId !== 0) {
      cancelAnimationFrame(overlayRafId);
      overlayRafId = 0;
    }
  });

  createEffect(() => {
    const tool = getActiveToolCategoryId();
    const preset = getCurrentPresetConfig(tool) as any;
    const size: number = preset?.size ?? 1;
    const shape: 'circle' | 'square' = preset?.shape ?? 'square';

    const preview = previewMaskManager.get(shape, size);
    setCachedPreview(preview);
    setCachedLocalPath(preview?.pathCmds);
  });

  // Rebuild pen outline path string only when brush shape/size or zoom changes
  createEffect(() => {
    const localPath = cachedLocalPath();
    if (!localPath) {
      setPenOutlinePath('');
      return;
    }
    setPenOutlinePath(localPath.toString(interactStore.zoom));
  });

  // Pen outline position (translate only — avoids rebuilding SVG path string on every pointer move)
  createEffect(() => {
    const tool = getActiveToolCategoryId();
    const mouse = interactStore.lastPointerOnCanvas;
    const preview = cachedPreview();
    if ((tool === TOOL_CATEGORIES.PEN || tool === TOOL_CATEGORIES.ERASER) && mouse && preview && isToolAllowedInCurrentLayer()) {
      const collecting = perfCollector.isCollecting();
      const t0 = collecting ? performance.now() : 0;
      const { x: cx, y: cy } = preview.bitmaskShape.prePositionTransform(mouse);
      const tx = (cx + preview.bitmaskShape.offsetX) * interactStore.zoom;
      const ty = (cy + preview.bitmaskShape.offsetY) * interactStore.zoom;
      setPenOutlineTransform(`translate(${tx} ${ty})`);
      setPenOutlineVisible(true);
      if (collecting) {
        perfCollector.recordPhaseOnActiveOp('svgOutline', performance.now() - t0, true);
      }
    } else {
      setPenOutlineVisible(false);
    }
  });

  // Wrapper: pan だけ (zoom は座標へ直接反映し stroke を不変に保つ)
  const panWrapperStyle = (): JSX.CSSProperties => ({
    position: 'absolute',
    top: '0px',
    left: '0px',
    transform: `translate3d(${interactStore.offsetOrigin.x + interactStore.offset.x}px, ${interactStore.offsetOrigin.y + interactStore.offset.y}px, 0px)`,
    'transform-origin': '0 0',
    'pointer-events': 'none',
    'z-index': 'var(--zindex-canvas-overlay)',
    'will-change': 'transform',
  });

  // rotate + flip (中心基準)  ※ zoom は含まない
  const rotateFlipStyle = (): JSX.CSSProperties => {
    const w = logicalWidth() * interactStore.zoom; // サイズはズーム反映
    const h = logicalHeight() * interactStore.zoom;
    const cx = w / 2;
    const cy = h / 2;
    const sx = interactStore.horizontalFlipped ? -1 : 1;
    const sy = interactStore.verticalFlipped ? -1 : 1;
    const rot = interactStore.rotation;
    return {
      position: 'absolute',
      top: '0px',
      left: '0px',
      width: `${w}px`,
      height: `${h}px`,
      transform: `translate3d(${cx}px, ${cy}px, 0px) rotate(${rot}deg) scale3d(${sx}, ${sy}, 1) translate3d(${-cx}px, ${-cy}px, 0px)`,
      'transform-origin': '0 0',
      'pointer-events': 'none',
      'will-change': 'transform',
    };
  };

  return (
    <>
      <div style={panWrapperStyle()}>
        <div style={rotateFlipStyle()}>
          <svg
            // viewBox は論理座標系、width/height はズーム反映済レイアウト (座標は内部で拡大済)
            viewBox={`0 0 ${logicalWidth() * interactStore.zoom} ${logicalHeight() * interactStore.zoom}`}
            xmlns='http://www.w3.org/2000/svg'
            style={
              {
                position: 'absolute',
                top: '0px',
                left: '0px',
                width: `${logicalWidth() * interactStore.zoom}px`,
                height: `${logicalHeight() * interactStore.zoom}px`,
                overflow: 'visible',
                pointerEvents: 'none',
                'shape-rendering': 'auto',
              } as JSX.CSSProperties
            }
          >
            <defs>
              <pattern
                id='area-pattern-animate'
                x={patternOffset()}
                y={patternOffset()}
                width='32'
                height='32'
                patternUnits='userSpaceOnUse'
                patternContentUnits='userSpaceOnUse'
              >
                {/* Background rectangle placed before the stripe path so it appears behind */}
                <rect x={0} y={0} width='32' height='32' fill={color.selectionFill} />
                <g innerHTML={areaPatternPath} />
              </pattern>
            </defs>

            <path
              d={lassoOutlinePath()}
              fill={lassoDisplayMode() === 'outline' ? '#00000050' : 'none'}
              fill-rule={lassoFillMode()}
              clip-rule='evenodd'
              stroke={lassoDisplayMode() === 'outline' ? color.selectionBorder : 'red'}
              stroke-width={1}
              vector-effect='non-scaling-stroke'
              pointer-events='none'
              stroke-dasharray={lassoDisplayMode() === 'outline' ? `${borderDash} ${borderDash}` : undefined}
              class={lassoDisplayMode() === 'outline' ? 'marching-ants-animation' : undefined}
              transform={`scale(${interactStore.zoom})`}
            />

            {/* Canvas border (debug) */}
            <rect
              width={logicalWidth() * interactStore.zoom}
              height={logicalHeight() * interactStore.zoom}
              fill='none'
              stroke={color.canvasBorder}
              stroke-width={1}
              vector-effect='non-scaling-stroke'
              pointer-events='none'
            />

            {/* ペン形状と選択範囲はリサイズ中は表示しない */}
            <Show when={interactStore.isCanvasSizeFrameMode === false}>
              {/* Pen hover preview */}
              <Show
                when={interactStore.isPointerOnStrokeDetectArea && globalConfig.editor.showPointedPixel && penOutlineVisible() && penOutlinePath()}
              >
                <path
                  d={penOutlinePath()}
                  transform={penOutlineTransform()}
                  fill='none'
                  stroke={color.border}
                  stroke-width={1}
                  vector-effect='non-scaling-stroke'
                  pointer-events='none'
                />
              </Show>

              {/* Selection outline */}
              <path
                id='selection-outline'
                d={selectionPath().toString(interactStore.zoom)}
                transform={`translate(${selectionOffset().x * interactStore.zoom} ${selectionOffset().y * interactStore.zoom})`}
                fill='url(#area-pattern-animate)'
                fill-rule='evenodd'
                clip-rule='evenodd'
                stroke={color.selectionBorder}
                stroke-width='1'
                vector-effect='non-scaling-stroke'
                pointer-events='none'
                stroke-dasharray={`${borderDash} ${borderDash}`}
                class='marching-ants-animation'
              />

              {/* Floating Area outline */}
              <path
                id='floating-area-outline'
                d={floatingAreaPath().toString(interactStore.zoom)}
                transform={`translate(${floatingOffset().x * interactStore.zoom} ${floatingOffset().y * interactStore.zoom})`}
                fill='url(#area-pattern-animate)'
                fill-rule='evenodd'
                clip-rule='evenodd'
                stroke={'#FF0000'}
                stroke-width='1'
                vector-effect='non-scaling-stroke'
                pointer-events='none'
                stroke-dasharray={`${borderDash} ${borderDash}`}
                class='marching-ants-animation'
              />
            </Show>
          </svg>
        </div>
      </div>
    </>
  );
};

export default CanvasOverlaySVG;

import type { BrushShape, Vec2 } from '@sledge-pdm/engine';
import type { FPS } from '~/config/types/FPS';
import { project } from '~/engine';
import { changeCanvasSize } from '~/features/canvas/actions';
import { fitCanvasInVisibleArea } from '~/features/canvas/service';
import { coordinateTransform } from '~/features/canvas/transform/CanvasPositionCalculator';
import { tryRedo, tryUndo } from '~/features/history/service';
import { cancelSelection } from '~/features/selection/service';
import { getActiveToolCategoryId, getSelectedPresetName, setActiveToolCategory } from '~/features/tools/ToolController';
import { DEFAULT_PRESET, PenPresetConfig, TOOL_CATEGORIES } from '~/features/tools/ToolTypes';
import { setToolStore, toolStore } from '~/stores/EditorStores';
import { globalConfig, setGlobalConfig } from '~/stores/GlobalStores';
import { requestCanvasRender } from '~/webgl/service';
import { perfCollector } from './PerfCollector';
import { savePerfDocumentDirect, type PerfSaveResult } from './PerfExporter';
import type { PerfLiveSnapshot, PerfLogDocument } from './types';

export type PerfBenchScenarioId =
  'stroke-1px-raw' | 'stroke-64px-raw' | 'stroke-100px-raw' | 'stroke-100px-move' | 'selection-rect' | 'undo-redo' | 'stroke-4k-100px-raw';

export interface PerfBenchSuiteOptions {
  label?: string;
  scenarios?: PerfBenchScenarioId[];
  include4k?: boolean;
  warmup?: boolean;
  targetFPS?: FPS;
  save?: boolean;
  outputPath?: string;
  restoreAfter?: boolean;
}

export interface PerfBenchSuiteResult {
  saved: boolean;
  path?: string;
  sessionId: string;
  label?: string;
  durationMs: number;
  opCount: number;
  frameCount: number;
  scenariosRun: PerfBenchScenarioId[];
  meta: PerfLogDocument['meta'];
}

export interface PerfBenchSuiteState {
  status: 'idle' | 'running' | 'done' | 'error';
  startedAtMs?: number;
  result?: PerfBenchSuiteResult;
  error?: string;
}

export interface SledgePerfBenchApi {
  isReady(): boolean;
  listScenarios(): PerfBenchScenarioId[];
  start(label?: string): void;
  stop(): Promise<PerfLogDocument | null>;
  stopAndSave(outputPath?: string): Promise<PerfSaveResult & { sessionId?: string; durationMs?: number; opCount?: number; frameCount?: number }>;
  dump(windowSeconds?: number, label?: string): Promise<PerfLogDocument | null>;
  dumpAndSave(
    windowSeconds?: number,
    label?: string,
    outputPath?: string
  ): Promise<PerfSaveResult & { sessionId?: string; durationMs?: number; opCount?: number; frameCount?: number }>;
  getLastDocument(): PerfLogDocument | null;
  getLiveSnapshot(): PerfLiveSnapshot;
  runSuite(options?: PerfBenchSuiteOptions): Promise<PerfBenchSuiteResult>;
  startSuiteAsync(options?: PerfBenchSuiteOptions): PerfBenchSuiteState;
  getSuiteState(): PerfBenchSuiteState;
}

declare global {
  interface Window {
    __sledgePerf?: SledgePerfBenchApi;
  }
}

const ALL_SCENARIOS: PerfBenchScenarioId[] = [
  'stroke-1px-raw',
  'stroke-64px-raw',
  'stroke-100px-raw',
  'stroke-100px-move',
  'selection-rect',
  'undo-redo',
  'stroke-4k-100px-raw',
];

const DEFAULT_1024_SCENARIOS: PerfBenchScenarioId[] = [
  'stroke-1px-raw',
  'stroke-64px-raw',
  'stroke-100px-raw',
  'stroke-100px-move',
  'selection-rect',
  'undo-redo',
];

let suiteState: PerfBenchSuiteState = { status: 'idle' };

export function isPerfBenchEnabled(): boolean {
  return Boolean(import.meta.env.DEV || import.meta.env.VITE_ENABLE_PERF_BENCH === '1');
}

export function installPerfBenchHook(): void {
  if (typeof window === 'undefined' || !isPerfBenchEnabled()) return;
  if (window.__sledgePerf) return;

  window.__sledgePerf = {
    isReady: () => Boolean(document.getElementById('interact-area')) && project.canvas.width > 0 && project.canvas.height > 0,
    listScenarios: () => [...ALL_SCENARIOS],
    start: (label?: string) => {
      if (!perfCollector.isEnabled()) perfCollector.setEnabled(true);
      perfCollector.startRecording(label);
    },
    stop: () => perfCollector.stopRecording(),
    stopAndSave: async (outputPath?: string) => {
      const doc = await perfCollector.stopRecording();
      if (!doc) return { saved: false };
      const res = await savePerfDocumentDirect(doc, outputPath);
      return {
        ...res,
        sessionId: doc.sessionId,
        durationMs: doc.durationMs,
        opCount: doc.ops.length,
        frameCount: doc.frames.count,
      };
    },
    dump: (windowSeconds = 30, label?: string) => perfCollector.dumpRecent(windowSeconds, label),
    dumpAndSave: async (windowSeconds = 30, label?: string, outputPath?: string) => {
      const doc = await perfCollector.dumpRecent(windowSeconds, label);
      if (!doc) return { saved: false };
      const res = await savePerfDocumentDirect(doc, outputPath);
      return {
        ...res,
        sessionId: doc.sessionId,
        durationMs: doc.durationMs,
        opCount: doc.ops.length,
        frameCount: doc.frames.count,
      };
    },
    getLastDocument: () => perfCollector.getLastDocument(),
    getLiveSnapshot: () => perfCollector.getLiveSnapshot(),
    runSuite,
    startSuiteAsync,
    getSuiteState: () => suiteState,
  };
}

function nextFrame(): Promise<number> {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

async function waitFrames(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    await nextFrame();
  }
}

function getInteractArea(): HTMLElement {
  const el = document.getElementById('interact-area');
  if (!el) {
    throw new Error('Perf bench requires an active editor window with #interact-area.');
  }
  return el;
}

function dispatchPointer(
  target: HTMLElement,
  type: 'pointerdown' | 'pointermove' | 'pointerrawupdate' | 'pointerup',
  canvasPos: Vec2,
  buttons: number
): void {
  const winPos = coordinateTransform.canvasToWindowVec2(canvasPos);
  const ev = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: winPos.x,
    clientY: winPos.y,
    buttons,
    button: 0,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
  });
  target.dispatchEvent(ev);
}

function buildLissajousPath(width: number, height: number, totalSteps: number, marginRatio = 0.08): Vec2[] {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const rx = width * (0.5 - marginRatio);
  const ry = height * (0.5 - marginRatio);
  const points: Vec2[] = [];
  for (let i = 0; i <= totalSteps; i++) {
    const t = (i / totalSteps) * Math.PI * 2;
    points.push({
      x: cx + Math.sin(t * 2) * rx,
      y: cy + Math.sin(t * 3) * ry,
    });
  }
  return points;
}

function setPenStyleSilent(size: number, shape: BrushShape = 'circle', opacity = 100): void {
  const presetName = getSelectedPresetName(TOOL_CATEGORIES.PEN) ?? DEFAULT_PRESET;
  setToolStore('tools', TOOL_CATEGORIES.PEN, 'presets', 'options', presetName, 'size', size);
  setToolStore('tools', TOOL_CATEGORIES.PEN, 'presets', 'options', presetName, 'shape', shape);
  setToolStore('tools', TOOL_CATEGORIES.PEN, 'presets', 'options', presetName, 'opacity', opacity);
}

async function runStrokeScenario(opts: { size: number; shape: BrushShape; useRawMove: boolean; frames: number; rawPerFrame: number }): Promise<void> {
  const area = getInteractArea();
  const { width, height } = project.canvas.size;
  setActiveToolCategory(TOOL_CATEGORIES.PEN);
  setPenStyleSilent(opts.size, opts.shape, 100);
  setGlobalConfig('editor', 'useRawMove', opts.useRawMove);
  coordinateTransform.clearCache();
  await waitFrames(2);

  const stepsPerFrame = opts.useRawMove ? opts.rawPerFrame : 1;
  const points = buildLissajousPath(width, height, opts.frames * stepsPerFrame);
  dispatchPointer(area, 'pointerdown', points[0], 1);

  let idx = 1;
  for (let f = 0; f < opts.frames; f++) {
    await nextFrame();
    if (opts.useRawMove) {
      for (let s = 0; s < stepsPerFrame && idx < points.length; s++, idx++) {
        dispatchPointer(area, 'pointerrawupdate', points[idx], 1);
      }
      dispatchPointer(area, 'pointermove', points[Math.min(idx - 1, points.length - 1)], 1);
    } else if (idx < points.length) {
      dispatchPointer(area, 'pointermove', points[idx], 1);
      idx++;
    }
  }

  await nextFrame();
  dispatchPointer(area, 'pointerup', points[points.length - 1], 0);
  await waitFrames(6);
}

async function runSelectionRectScenario(): Promise<void> {
  const area = getInteractArea();
  const { width, height } = project.canvas.size;
  setActiveToolCategory(TOOL_CATEGORIES.RECT_SELECTION);
  setGlobalConfig('editor', 'useRawMove', false);
  coordinateTransform.clearCache();
  await waitFrames(2);

  const start: Vec2 = { x: width * 0.08, y: height * 0.08 };
  const end: Vec2 = { x: width * 0.9, y: height * 0.9 };
  const steps = 35;

  dispatchPointer(area, 'pointerdown', start, 1);
  for (let i = 1; i <= steps; i++) {
    await nextFrame();
    const u = i / steps;
    dispatchPointer(area, 'pointermove', { x: start.x + (end.x - start.x) * u, y: start.y + (end.y - start.y) * u }, 1);
  }
  await nextFrame();
  dispatchPointer(area, 'pointerup', end, 0);
  await waitFrames(6);

  cancelSelection();
  await waitFrames(3);
}

async function runUndoRedoScenario(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    tryUndo();
    await waitFrames(4);
  }
  for (let i = 0; i < 3; i++) {
    tryRedo();
    await waitFrames(4);
  }
  await waitFrames(4);
}

async function runSuite(options: PerfBenchSuiteOptions = {}): Promise<PerfBenchSuiteResult> {
  getInteractArea();

  const include4k = options.include4k !== false;
  const scenarios =
    options.scenarios && options.scenarios.length > 0
      ? options.scenarios
      : include4k
        ? [...DEFAULT_1024_SCENARIOS, 'stroke-4k-100px-raw' as const]
        : [...DEFAULT_1024_SCENARIOS];

  const prevEnabled = perfCollector.isEnabled();
  const prevRawMove = globalConfig.editor.useRawMove;
  const prevTargetFps = globalConfig.performance.targetFPS;
  const prevTool = getActiveToolCategoryId();
  const penPresetName = getSelectedPresetName(TOOL_CATEGORIES.PEN) ?? DEFAULT_PRESET;
  const prevPenPreset = { ...(toolStore.tools[TOOL_CATEGORIES.PEN]?.presets?.options?.[penPresetName] as PenPresetConfig | undefined) };

  try {
    if (options.targetFPS) {
      setGlobalConfig('performance', 'targetFPS', options.targetFPS);
    }
    if (!perfCollector.isEnabled()) {
      perfCollector.setEnabled(true);
    }

    // Optional unrecorded warmup pass so V8 JIT and WebGL pipelines do not skew the first measured op
    if (options.warmup !== false) {
      cancelSelection();
      project.io.initNew({ width: 512, height: 512 }, { initialLayerName: 'warmup' });
      fitCanvasInVisibleArea();
      requestCanvasRender('perfBenchWarmup');
      coordinateTransform.clearCache();
      await waitFrames(4);
      await runStrokeScenario({ size: 32, shape: 'circle', useRawMove: true, frames: 12, rawPerFrame: 2 });
    }

    // Start from a clean, deterministic 1024x1024 canvas
    cancelSelection();
    project.io.initNew({ width: 1024, height: 1024 }, { initialLayerName: 'bench' });
    fitCanvasInVisibleArea();
    requestCanvasRender('perfBenchInit');
    setActiveToolCategory(TOOL_CATEGORIES.PEN);
    coordinateTransform.clearCache();
    await waitFrames(8);

    const label = options.label?.trim() || 'mcp-bench';
    perfCollector.startRecording(label);
    await waitFrames(6);

    const scenariosRun: PerfBenchScenarioId[] = [];
    for (const id of scenarios) {
      if (id === 'stroke-1px-raw') {
        await runStrokeScenario({ size: 1, shape: 'circle', useRawMove: true, frames: 60, rawPerFrame: 4 });
      } else if (id === 'stroke-64px-raw') {
        await runStrokeScenario({ size: 64, shape: 'circle', useRawMove: true, frames: 60, rawPerFrame: 4 });
      } else if (id === 'stroke-100px-raw') {
        await runStrokeScenario({ size: 100, shape: 'circle', useRawMove: true, frames: 60, rawPerFrame: 4 });
      } else if (id === 'stroke-100px-move') {
        await runStrokeScenario({ size: 100, shape: 'circle', useRawMove: false, frames: 60, rawPerFrame: 1 });
      } else if (id === 'selection-rect') {
        await runSelectionRectScenario();
      } else if (id === 'undo-redo') {
        await runUndoRedoScenario();
      } else if (id === 'stroke-4k-100px-raw') {
        changeCanvasSize({ width: 3840, height: 2160 });
        fitCanvasInVisibleArea();
        coordinateTransform.clearCache();
        await waitFrames(8);
        await runStrokeScenario({ size: 100, shape: 'circle', useRawMove: true, frames: 75, rawPerFrame: 4 });
      }
      scenariosRun.push(id);
    }

    await waitFrames(6);
    const doc = await perfCollector.stopRecording();
    if (!doc) {
      throw new Error('Perf bench recording returned null document.');
    }

    let saveRes: PerfSaveResult = { saved: false };
    if (options.save !== false) {
      saveRes = await savePerfDocumentDirect(doc, options.outputPath);
    }

    return {
      saved: saveRes.saved,
      path: saveRes.path,
      sessionId: doc.sessionId,
      label: doc.label,
      durationMs: doc.durationMs,
      opCount: doc.ops.length,
      frameCount: doc.frames.count,
      scenariosRun,
      meta: doc.meta,
    };
  } finally {
    if (perfCollector.isRecording()) {
      perfCollector.cancelRecording();
    }
    if (options.restoreAfter !== false) {
      setGlobalConfig('editor', 'useRawMove', prevRawMove);
      setGlobalConfig('performance', 'targetFPS', prevTargetFps);
      setActiveToolCategory(prevTool);
      if (prevPenPreset.size !== undefined) {
        setPenStyleSilent(prevPenPreset.size, prevPenPreset.shape ?? 'circle', prevPenPreset.opacity ?? 100);
      }
      perfCollector.setEnabled(prevEnabled);
    }
  }
}

function startSuiteAsync(options?: PerfBenchSuiteOptions): PerfBenchSuiteState {
  if (suiteState.status === 'running') {
    return suiteState;
  }
  suiteState = { status: 'running', startedAtMs: Date.now() };
  void runSuite(options)
    .then((result) => {
      suiteState = { status: 'done', startedAtMs: suiteState.startedAtMs, result };
    })
    .catch((err) => {
      suiteState = {
        status: 'error',
        startedAtMs: suiteState.startedAtMs,
        error: err instanceof Error ? err.message : String(err),
      };
    });
  return suiteState;
}

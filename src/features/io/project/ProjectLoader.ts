import {
  decodeLegacyProjectObject,
  decodeProjectBytes,
  isLoadedSledgeProject,
  type LegacyProjectBase,
  type LoadedSledgeProject,
  type RawPixelData,
} from '@sledge-pdm/engine';
import { clearAllRenderOverlays, project } from '~/engine';
import { runExclusive, type BusyMode } from '~/features/busy';
import { addRecentFile } from '~/features/config/RecentFileController';
import { isSledgeProjectFile } from '~/features/io/Extensions';
import { ErrorTypes, type LoadError } from '~/features/io/types/LoadError';
import { logSystemError, logUserError } from '~/features/log/service';
import { perfCollector } from '~/features/perf';
import { markProjectSaved } from '~/features/project';
import { CURRENT_PROJECT_VERSION } from '~/features/project/Consts';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { selectionManager } from '~/features/selection/SelectionManager';
import { defaultInteractStore } from '~/stores/editor/InteractStore';
import { setInteractStore, setIOStore } from '~/stores/EditorStores';
import { FileLocation } from '~/types/FileLocation';
import { loadImageData, loadLocalImage } from '~/utils/DataUtils';
import { pathToFileLocation } from '~/utils/FileUtils';
import { fs } from '~/utils/platform';
import { getCurrentVersion } from '~/utils/VersionUtils';
import { tryGetImageFromClipboard } from '../clipboard/ClipboardUtils';
import { applyProjectLocation, applyProjectLocationFromPathOrEmpty } from './ProjectLocationManager';

export type LoadType = 'new' | 'path' | 'projectObj' | 'image' | 'clipboard';

export interface NewProjectLoadOption {
  width: number;
  height: number;
}

export interface PathLoadOption {
  path: string;
}

export interface ProjectObjLoadOption {
  project: LegacyProjectBase | Uint8Array | LoadedSledgeProject;
  locationOverride?: FileLocation;
}

export interface ImageLoadOptions {
  name?: string;
  buffer: RawPixelData;
  width: number;
  height: number;
}

export interface ClipboardLoadOptions {
  name?: string;
}

export type InitialLoadRequest =
  | { type: 'new'; option: NewProjectLoadOption }
  | { type: 'path'; option: PathLoadOption }
  | { type: 'projectObj'; option: ProjectObjLoadOption }
  | { type: 'image'; option: ImageLoadOptions }
  | { type: 'clipboard'; option: ClipboardLoadOptions };

interface InternalLoadResult {
  ok: boolean;
  error?: LoadError;
  path?: string;
}

export interface LoadResult extends InternalLoadResult {
  type: LoadType;
}

const LOG_LABEL = 'ProjectLoader';

const getErrorStacktrace = (e: unknown): string | undefined => (e instanceof Error ? e.stack : undefined);

export async function loadProject(request: InitialLoadRequest, options?: { busy?: BusyMode }): Promise<LoadResult> {
  return (
    (await runExclusive('projectLoad', () => dispatchLoad(request), {
      mode: options?.busy ?? 'acquire',
      onRejected: (): LoadResult => ({
        ok: false,
        error: { type: ErrorTypes.INTERNAL_ERROR, detail: 'Another operation is running. Try loading again once it finishes.' },
        type: request.type,
      }),
    })) ?? { ok: false, type: request.type }
  );
}

async function dispatchLoad(request: InitialLoadRequest): Promise<LoadResult> {
  let result: InternalLoadResult;
  switch (request.type) {
    case 'new':
      result = await loadNewProject(request.option);
      break;
    case 'path':
      result = await loadFromPath(request.option);
      break;
    case 'projectObj':
      result = await loadFromProjectObj(request.option);
      break;
    case 'image':
      result = loadFromImage(request.option);
      break;
    case 'clipboard':
      result = await loadFromClipboard(request.option);
      break;
  }

  return { ...result, type: request.type };
}

function applyLoadedProject(loaded: LoadedSledgeProject): void {
  clearAllRenderOverlays();
  project.io.load(loaded);
  if (loaded.legacyHints?.preserveAspectRatio !== undefined) {
    setInteractStore('imagePreserveAspectRatio', loaded.legacyHints.preserveAspectRatio);
  }
  setIOStore('loadProjectVersion', {
    sledge: loaded.sledgeVersion || '',
    project: loaded.sourceVersion,
  });
}

function resetUiBeforeSwap() {
  floatingMoveManager.cancel();
  clearAllRenderOverlays();
  selectionManager.clearFront();
  setInteractStore(structuredClone(defaultInteractStore));
  setIOStore('savedLocation', { name: undefined, path: undefined });
  setIOStore('loadProjectVersion', undefined);
}

async function loadNewProject(options: NewProjectLoadOption): Promise<InternalLoadResult> {
  try {
    resetUiBeforeSwap();
    const { width, height } = options;
    const sledgeVersion = await getCurrentVersion();
    setIOStore('loadProjectVersion', {
      project: CURRENT_PROJECT_VERSION,
      sledge: sledgeVersion,
    });
    applyProjectLocation(undefined, 'new_project');
    project.io.initNew({ width, height }, { sledgeVersion, initialLayerName: 'layer 1' });
    markProjectSaved();
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      error: {
        type: ErrorTypes.FAILED_LOAD_RUNTIME,
        detail: `Error loading new project: ${e}`,
        stacktrace: getErrorStacktrace(e),
      },
    };
  }
}

async function loadFromPath(options: PathLoadOption): Promise<InternalLoadResult> {
  const path = options.path;

  let fileExists = false;
  try {
    fileExists = await fs.exists(path);
  } catch (_e) {
    // pass through
  }

  if (fileExists) {
    const result = isSledgeProjectFile(path) ? await loadFromPathProject(path) : await loadFromPathImage(path);
    if (result.ok) {
      addRecentFile(pathToFileLocation(path));
    }
    return result;
  } else {
    logSystemError('Project file not found.', { label: LOG_LABEL, details: [path] });
    logUserError('failed to open project file.', { label: LOG_LABEL, persistent: true });
    return {
      ok: false,
      error: { type: ErrorTypes.FILE_NOT_FOUND, detail: `Project file not found.` },
      path,
    };
  }
}

async function loadFromPathProject(path: string): Promise<InternalLoadResult> {
  const perfOp = perfCollector.beginOp({
    kind: 'io.load',
    category: 'io',
    mode: 'oneshot',
    params: { format: 'sledge' },
  });
  try {
    const tDisk0 = perfOp ? performance.now() : 0;
    const raw = await fs.readFile(path);
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer);
    if (perfOp) {
      perfOp.addPhase('diskIo', performance.now() - tDisk0);
      perfOp.setParam('bytes', bytes.byteLength);
    }
    const tDec0 = perfOp ? performance.now() : 0;
    const loaded = await decodeProjectBytes(bytes);
    if (perfOp) perfOp.addPhase('decode', performance.now() - tDec0);

    const tApply0 = perfOp ? performance.now() : 0;
    resetUiBeforeSwap();
    applyProjectLocationFromPathOrEmpty(path, 'project');
    applyLoadedProject(loaded);
    markProjectSaved();
    if (perfOp) {
      perfOp.addPhase('apply', performance.now() - tApply0);
      perfOp.setParam('tileCount', project.getStats().tileCount);
      perfOp.end('completed');
    }
    return { ok: true, path };
  } catch (e) {
    perfOp?.end('failed');
    logSystemError('Failed to read project.', { label: LOG_LABEL, details: [path, e] });
    logUserError('failed to open project file.', { label: LOG_LABEL, details: [e], persistent: true });
    return {
      ok: false,
      error: {
        type: ErrorTypes.FAILED_LOAD_RUNTIME,
        detail: `Error loading project from path: ${e}`,
        stacktrace: getErrorStacktrace(e),
      },
      path,
    };
  }
}

async function loadFromPathImage(path: string): Promise<InternalLoadResult> {
  try {
    const bitmap = await loadLocalImage(path);
    const imageData = await loadImageData(bitmap);
    bitmap.close();
    resetUiBeforeSwap();
    const loc = applyProjectLocationFromPathOrEmpty(path, 'image');
    const result = applyImageToProject({
      name: loc?.name,
      buffer: new Uint8ClampedArray(imageData.data),
      width: imageData.width,
      height: imageData.height,
    });
    markProjectSaved();
    return { ...result, path };
  } catch (e) {
    logSystemError('Failed to import image from path.', { label: LOG_LABEL, details: [path, e] });
    logUserError('failed to import image.', { label: LOG_LABEL, persistent: true });
    return {
      ok: false,
      error: { type: ErrorTypes.FAILED_LOAD_RUNTIME, detail: `Error loading project from image: ${e}`, stacktrace: getErrorStacktrace(e) },
      path,
    };
  }
}

async function loadFromProjectObj(options: ProjectObjLoadOption): Promise<InternalLoadResult> {
  try {
    const loaded =
      options.project instanceof Uint8Array
        ? await decodeProjectBytes(options.project)
        : isLoadedSledgeProject(options.project)
          ? options.project
          : await decodeLegacyProjectObject(options.project as LegacyProjectBase);

    resetUiBeforeSwap();
    setIOStore('openAs', 'project');
    applyLoadedProject(loaded);
    if (options.locationOverride) setIOStore('savedLocation', options.locationOverride);
    markProjectSaved();
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      error: { type: ErrorTypes.FAILED_LOAD_RUNTIME, detail: `Error loading project from project data: ${e}`, stacktrace: getErrorStacktrace(e) },
    };
  }
}

function applyImageToProject(options: ImageLoadOptions): InternalLoadResult {
  setIOStore('openAs', 'image');
  const size = { width: options.width, height: options.height };
  project.io.resetWithLayers([{ name: options.name ?? 'layer 1', rgba: options.buffer }], size);
  return { ok: true };
}

function loadFromImage(options: ImageLoadOptions): InternalLoadResult {
  try {
    resetUiBeforeSwap();
    const result = applyImageToProject(options);
    markProjectSaved();
    return result;
  } catch (e) {
    return {
      ok: false,
      error: { type: ErrorTypes.FAILED_LOAD_RUNTIME, detail: `Error loading project from image: ${e}`, stacktrace: getErrorStacktrace(e) },
    };
  }
}

async function loadFromClipboard(options: ClipboardLoadOptions): Promise<InternalLoadResult> {
  try {
    const imgData = await tryGetImageFromClipboard();
    if (!imgData) {
      throw new Error('failed to load image.');
    }

    resetUiBeforeSwap();
    const { width, height, buffer } = imgData;
    applyImageToProject({
      name: options.name ?? 'clipboard image',
      width,
      height,
      buffer,
    });
    markProjectSaved();
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      error: { type: ErrorTypes.FAILED_LOAD_RUNTIME, detail: `Error loading project from clipboard: ${e}`, stacktrace: getErrorStacktrace(e) },
    };
  }
}

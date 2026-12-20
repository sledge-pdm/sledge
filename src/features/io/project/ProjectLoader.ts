import { FileLocation, LoadedSledgeProject, loadSledgeProjectBytes, ProjectBase, RawPixelData } from '@sledge-pdm/core';
import { projectSession } from '~/engine';
import { runExclusive, type BusyMode } from '~/features/busy';
import { setSavedLocation } from '~/features/config';
import { addRecentFile } from '~/features/config/RecentFileController';
import { clearImagePoolBlobUrls } from '~/features/image_pool/blobManager';
import { addLayer } from '~/features/layer';
import { logSystemError, logUserError } from '~/features/log/service';
import { markProjectSaved } from '~/features/project';
import { CURRENT_PROJECT_VERSION } from '~/features/project/Consts';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { selectionManager } from '~/features/selection/SelectionManager';
import { defaultInteractStore } from '~/stores/editor/InteractStore';
import { setInteractStore, setIOStore } from '~/stores/EditorStores';
import { applyLoadedProjectToRuntime, initRuntimeProject } from '~/stores/RuntimeProject';
import { loadImageData, loadLocalImage } from '~/utils/DataUtils';
import { pathToFileLocation } from '~/utils/FileUtils';
import { fs } from '~/utils/platform';
import { getCurrentVersion } from '~/utils/VersionUtils';
import { updateFrascoCanvas } from '~/webgl/service';
import { tryGetImageFromClipboard } from '../clipboard/ClipboardUtils';
import { applyProjectLocation, applyProjectLocationFromPathOrEmpty } from './ProjectLocationManager';

type LoadType = 'new' | 'path' | 'projectObj' | 'image' | 'clipboard';

interface LoadOption {}

interface NewProjectLoadOption extends LoadOption {
  width: number;
  height: number;
}

interface PathLoadOption extends LoadOption {
  path: string;
}

interface ProjectObjLoadOption extends LoadOption {
  project: ProjectBase | Uint8Array | LoadedSledgeProject;
  locationOverride?: FileLocation;
}

interface ImageLoadOptions extends LoadOption {
  name?: string;
  buffer: RawPixelData;
  width: number;
  height: number;
}

interface ClipboardLoadOptions extends LoadOption {
  name?: string;
}

export enum ErrorTypes {
  FILE_NOT_FOUND,
  INTERNAL_ERROR,
  FAILED_LOAD_RUNTIME,
  UNKNOWN_ERROR,
}

export interface LoadError {
  type: ErrorTypes;
  detail: string;
  stacktrace?: string;
}

const getErrorStacktrace = (e: unknown): string | undefined => (e instanceof Error ? e.stack : undefined);

interface InternalLoadResult {
  ok: boolean;
  error?: LoadError;
  path?: string;
}

export type InitialLoadRequest =
  | { type: 'new'; option: { width: number; height: number } }
  | { type: 'path'; option: { path: string } }
  | { type: 'projectObj'; option: ProjectObjLoadOption }
  | { type: 'image'; option: ImageLoadOptions }
  | { type: 'clipboard'; option: ClipboardLoadOptions };

export interface LoadResult extends InternalLoadResult {
  type: LoadType;
}

const LOG_LABEL = 'ProjectLoader';

export class ProjectLoader<T extends LoadOption> {
  constructor(
    private type: LoadType,
    private options: T
  ) {}

  static getRequestFromNew(option: NewProjectLoadOption): InitialLoadRequest {
    return { type: 'new', option };
  }
  static getRequestFromPath(option: PathLoadOption): InitialLoadRequest {
    return { type: 'path', option };
  }
  static getRequestFromProjectObj(option: ProjectObjLoadOption): InitialLoadRequest {
    return { type: 'projectObj', option };
  }
  static getRequestFromImage(option: ImageLoadOptions): InitialLoadRequest {
    return { type: 'image', option };
  }
  static getRequestFromClipboard(option: ClipboardLoadOptions): InitialLoadRequest {
    return { type: 'clipboard', option };
  }

  static fromNew(option: NewProjectLoadOption) {
    return new ProjectLoader<NewProjectLoadOption>('new', option);
  }
  static fromPath(option: PathLoadOption) {
    return new ProjectLoader<PathLoadOption>('path', option);
  }
  static fromProjectObj(option: ProjectObjLoadOption) {
    return new ProjectLoader<ProjectObjLoadOption>('projectObj', option);
  }
  static fromImage(option: ImageLoadOptions) {
    return new ProjectLoader<ImageLoadOptions>('image', option);
  }
  static fromClipboard(option: ClipboardLoadOptions) {
    return new ProjectLoader<ClipboardLoadOptions>('clipboard', option);
  }

  static isProjectPath(path: string) {
    return path.endsWith('.sledge');
  }

  public async load(options?: { busy?: BusyMode }): Promise<LoadResult> {
    return (
      (await runExclusive('projectLoad', () => this.loadInternal(), {
        mode: options?.busy ?? 'acquire',
        onRejected: (): LoadResult => ({
          ok: false,
          error: { type: ErrorTypes.INTERNAL_ERROR, detail: 'Another operation is running. Try loading again once it finishes.' },
          type: this.type,
        }),
      })) ?? { ok: false, type: this.type }
    );
  }

  private async loadInternal(): Promise<LoadResult> {
    let result: InternalLoadResult;
    switch (this.type) {
      case 'new':
        result = await loadNewProject(this.options as unknown as NewProjectLoadOption);
        break;
      case 'path':
        result = await loadFromPath(this.options as unknown as PathLoadOption);
        break;
      case 'projectObj':
        result = await loadFromProjectObj(this.options as unknown as ProjectObjLoadOption);
        break;
      case 'image':
        result = await loadFromImage(this.options as unknown as ImageLoadOptions);
        break;
      case 'clipboard':
        result = await loadFromClipboard(this.options as unknown as ClipboardLoadOptions);
        break;
    }

    return { ...result, type: this.type };
  }
}

function resetUiBeforeSwap() {
  floatingMoveManager.cancel();
  selectionManager.clearFront();
  clearImagePoolBlobUrls();
  setInteractStore(structuredClone(defaultInteractStore));
  setIOStore('savedLocation', { name: undefined, path: undefined });
  setIOStore('loadProjectVersion', undefined);
}

async function loadNewProject(options: NewProjectLoadOption): Promise<InternalLoadResult> {
  try {
    resetUiBeforeSwap();
    const { width, height } = options;
    const sledgeVersion = await getCurrentVersion();
    setIOStore('openAs', 'new_project');
    setIOStore('loadProjectVersion', {
      project: CURRENT_PROJECT_VERSION,
      sledge: sledgeVersion,
    });
    applyProjectLocation(undefined, 'new_project');
    projectSession.initNewProject({ width, height }, { sledgeVersion, initialLayerName: 'layer 1' });
    markProjectSaved();
    updateFrascoCanvas('loadNewProject');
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
    // Let pass through as not existing file
  }

  if (fileExists) {
    const result = ProjectLoader.isProjectPath(path) ? await loadFromPathProject(path) : await loadFromPathImage(path);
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

/**
 * Non-destructive load: reads & decodes the entire .sledge file (V3 OR legacy V0/V1/V2)
 * before touching the currently open project!
 */
async function loadFromPathProject(path: string): Promise<InternalLoadResult> {
  try {
    const raw = await fs.readFile(path);
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer);
    const loaded = await loadSledgeProjectBytes(bytes);

    resetUiBeforeSwap();
    setIOStore('openAs', 'project');
    applyProjectLocationFromPathOrEmpty(path, 'project');
    applyLoadedProjectToRuntime(loaded);
    setSavedLocation(path);
    markProjectSaved();
    updateFrascoCanvas('loadFromPathProject');
    return { ok: true, path };
  } catch (e) {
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
    resetUiBeforeSwap();
    setIOStore('openAs', 'image');
    const loc = applyProjectLocationFromPathOrEmpty(path, 'image');
    const result = await applyImageToProject({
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
    // Validate & decode BEFORE wiping existing UI/session
    const loaded =
      options.project instanceof Uint8Array
        ? await loadSledgeProjectBytes(options.project)
        : 'sourceVersion' in options.project && 'data' in options.project && 'chunks' in options.project
          ? (options.project as LoadedSledgeProject)
          : undefined;

    resetUiBeforeSwap();
    setIOStore('openAs', 'project');
    if (loaded) {
      applyLoadedProjectToRuntime(loaded);
    } else {
      await initRuntimeProject(options.project);
    }
    if (options.locationOverride) setIOStore('savedLocation', options.locationOverride);
    markProjectSaved();
    updateFrascoCanvas('loadFromProjectObj');
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      error: { type: ErrorTypes.FAILED_LOAD_RUNTIME, detail: `Error loading project from project data: ${e}`, stacktrace: getErrorStacktrace(e) },
    };
  }
}

async function applyImageToProject(options: ImageLoadOptions): Promise<InternalLoadResult> {
  setIOStore('openAs', 'image');
  const size = { width: options.width, height: options.height };
  projectSession.resetEmpty(size);
  addLayer(
    { name: options.name ?? 'layer 1' },
    {
      register: false,
      uniqueName: false,
      initImage: options.buffer,
    }
  );
  updateFrascoCanvas('applyImageToProject');
  return { ok: true };
}

async function loadFromImage(options: ImageLoadOptions): Promise<InternalLoadResult> {
  try {
    resetUiBeforeSwap();
    return await applyImageToProject(options);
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
    await applyImageToProject({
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

import { createSignal } from 'solid-js';
import { finalizeActiveFrameInteractions } from '~/components/canvas/overlays/OnCanvasFrameInteract';
import { finalizeActiveStroke, project } from '~/engine';
import { formatProgress, isBusy, runExclusive, setBusyProgress, type BusyHandle, type BusyMode } from '~/features/busy';
import { setSavedLocation } from '~/features/config';
import { addRecentFile } from '~/features/config/RecentFileController';
import { logSystemError, logSystemInfo, logSystemWarn, logUserError, logUserInfo, logUserSuccess, logUserWarn } from '~/features/log/service';
import { markProjectSaved } from '~/features/project';
import { CURRENT_PROJECT_VERSION } from '~/features/project/Consts';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { ioStore, setIOStore } from '~/stores/EditorStores';
import { exportRuntimeProjectV3Bytes } from '~/stores/RuntimeProject';
import { eventBus, SaveProgressPhase } from '~/utils/EventBus';
import { getFileNameWithoutExtension, normalizeJoin, pathToFileLocation, projectSaveDir } from '~/utils/FileUtils';
import { getCurrentVersion } from '~/utils/VersionUtils';
import { core, dialog, fs } from '~/utils/platform';

function settleInFlightInteractions(): void {
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (active instanceof HTMLElement && isEditableElement(active)) {
    active.blur();
  }
  finalizeActiveStroke();
  if (floatingMoveManager.isMoving()) {
    floatingMoveManager.commit();
  }
  finalizeActiveFrameInteractions();
}

function isEditableElement(element: HTMLElement): boolean {
  const tagName = element.tagName.toLowerCase();
  return tagName === 'input' || tagName === 'textarea' || tagName === 'select' || element.isContentEditable;
}

async function folderSelection(nameWOExtension: string) {
  const defaultPath = normalizeJoin(await projectSaveDir(), `${nameWOExtension}.sledge`);
  return await dialog.save({
    title: 'save sledge project',
    defaultPath,
    canCreateDirectories: true,
    filters: [{ name: 'sledge project', extensions: ['sledge'] }],
  });
}

const LOG_LABEL = 'ProjectSave';

type SaveProgressReporter = (phase: SaveProgressPhase, done: number, total: number) => void;

function reportSaveProgress(phase: SaveProgressPhase, done: number, total: number): void {
  logUserInfo(`saving project... [${formatProgress({ phase, done, total })}]`, {
    label: LOG_LABEL,
    channels: ['bottomBar'],
    persistent: true,
  });
  if (done === 0) logSystemInfo(`save phase: ${phase} (${total})`, { label: LOG_LABEL });

  setBusyProgress({ phase, done, total });
  eventBus.emit('project:saveProgress', { phase, done, total });
}

export async function getPackedCurrentProject(options?: { signal?: AbortSignal; onProgress?: SaveProgressReporter }): Promise<Uint8Array> {
  const { signal, onProgress } = options ?? {};
  return await exportRuntimeProjectV3Bytes({ signal, onProgress });
}

async function writeProjectFile(path: string, data: Uint8Array): Promise<void> {
  const tempPath = `${path}.saving`;
  await fs.writeFile(tempPath, data);
  try {
    await fs.rename(tempPath, path);
  } catch (error) {
    try {
      await fs.remove(tempPath);
    } catch (_e) {
      // ignore temp cleanup failure
    }
    throw error;
  }
}

function downloadProjectFile(fileName: string, data: Uint8Array): void {
  const blob = new Blob([data.slice()], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

type SaveTarget = { name?: string; existingPath?: string };

export type SaveResult = 'saved' | 'failed' | 'cancelled';

const [saveInFlight, setSaveInFlight] = createSignal<Promise<SaveResult>>();
let saveInFlightTarget: SaveTarget | undefined;
let saveAbort: AbortController | undefined;
let writeStarted = false;

export interface SaveProjectOptions {
  busy?: BusyMode;
}

export async function saveProject(name?: string, existingPath?: string, options?: SaveProjectOptions): Promise<SaveResult> {
  const running = saveInFlight();
  if (running) {
    if (saveInFlightTarget?.name === name && saveInFlightTarget?.existingPath === existingPath) {
      logSystemWarn('Save already in progress. Reusing the in-flight save.', { label: LOG_LABEL });
      return running;
    }
    logUserWarn('another save is still running.', { label: LOG_LABEL, persistent: true });
    return 'failed';
  }

  const busyMode = options?.busy ?? 'acquire';
  if (busyMode === 'acquire' && isBusy()) {
    logUserWarn('another operation is still running.', { label: LOG_LABEL, persistent: true });
    return 'failed';
  }

  const controller = new AbortController();
  saveAbort = controller;
  saveInFlightTarget = { name, existingPath };
  writeStarted = false;
  const save = runExclusive(
    'save',
    async (handle) => {
      settleInFlightInteractions();
      return await saveProjectExclusive(name, existingPath, controller.signal, handle);
    },
    {
      mode: busyMode,
      deferDialog: true,
      onRejected: (): SaveResult => 'failed',
    }
  )
    .then((result) => result ?? 'failed')
    .finally(() => {
      setSaveInFlight(undefined);
      saveInFlightTarget = undefined;
      writeStarted = false;
      if (saveAbort === controller) saveAbort = undefined;
    });
  setSaveInFlight(save);
  return save;
}

export function isSaveInProgress(): boolean {
  return saveInFlight() !== undefined;
}

export function isSaveCancellable(): boolean {
  return saveInFlight() !== undefined && !writeStarted;
}

export function cancelSave(): boolean {
  if (!isSaveCancellable()) return false;
  saveAbort?.abort();
  return true;
}

function handleSaveAborted(error: unknown, signal: AbortSignal | undefined, label: string): boolean {
  if (!signal?.aborted) return false;
  logUserWarn('project save cancelled.', { label, details: [error] });
  eventBus.emit('project:saveCancelled', {});
  return true;
}

async function selectSavePath(name?: string, existingPath?: string): Promise<string | null> {
  if (ioStore.openAs === 'project' && existingPath && name) {
    const loadedProjectVersion = ioStore.loadProjectVersion?.project ?? 0;
    const isOW = ioStore.savedLocation.path === existingPath && ioStore.savedLocation.name === name;
    if (isOW && loadedProjectVersion !== CURRENT_PROJECT_VERSION) {
      const confirmResult = await dialog.confirm(
        `Trying to overwrite project that has outdated version.

old: V${loadedProjectVersion}
new: V${CURRENT_PROJECT_VERSION}

After overwrite, you cannot open this project in old version of sledge.`,
        {
          okLabel: 'Save Anyway',
          cancelLabel: 'Cancel',
          kind: 'warning',
          title: 'Overwrite outdated project',
        }
      );

      if (!confirmResult) return null;
    }
    return normalizeJoin(existingPath, name);
  }

  return await folderSelection(name ? getFileNameWithoutExtension(name) : 'new project');
}

function applySaveToStores(sledgeVersion: string, savedRevision: number): void {
  setIOStore('loadProjectVersion', {
    sledge: sledgeVersion,
    project: CURRENT_PROJECT_VERSION,
  });
  setIOStore('openAs', 'project');
  project.io.setLastSavedAt(Date.now());
  markProjectSaved(savedRevision);
}

function reportSaveFailure(error: unknown, options?: { systemMessage?: string; details?: unknown[] }): SaveResult {
  logSystemError(options?.systemMessage ?? 'Error saving project.', { label: LOG_LABEL, details: [error, ...(options?.details ?? [])] });
  logUserError('project save failed.', { label: LOG_LABEL, details: [error], persistent: true });
  eventBus.emit('project:saveFailed', { error });
  return 'failed';
}

function reportSaveDeclined(): SaveResult {
  eventBus.emit('project:saveCancelled', {});
  logUserWarn('project save cancelled.', { label: LOG_LABEL });
  return 'cancelled';
}

async function saveProjectExclusive(name?: string, existingPath?: string, signal?: AbortSignal, handle?: BusyHandle): Promise<SaveResult> {
  if (!core.isTauri()) {
    handle?.presentDialog();
    try {
      const fileNameWOExtension = getFileNameWithoutExtension(name ?? ioStore.savedLocation.name ?? 'new project');
      const fileName = `${fileNameWOExtension}.sledge`;
      const savedRevision = ioStore.projectRevision;
      const sledgeVersion = await getCurrentVersion();
      const bytes = await getPackedCurrentProject({ signal, onProgress: reportSaveProgress });
      writeStarted = true;
      reportSaveProgress('write', 0, 1);
      downloadProjectFile(fileName, bytes);
      signal?.throwIfAborted();
      reportSaveProgress('write', 1, 1);

      setIOStore('savedLocation', {
        path: undefined,
        name: fileName,
      });
      applySaveToStores(sledgeVersion, savedRevision);
      logUserSuccess('project saved.', { label: LOG_LABEL, persistent: true });
      return 'saved';
    } catch (error) {
      if (handleSaveAborted(error, signal, LOG_LABEL)) return 'cancelled';
      return reportSaveFailure(error);
    }
  }

  let selectedPath: string | null;
  try {
    selectedPath = await selectSavePath(name, existingPath);
  } catch (error) {
    return reportSaveFailure(error, { systemMessage: 'Error selecting save destination.' });
  }
  if (typeof selectedPath !== 'string') return reportSaveDeclined();

  handle?.presentDialog();
  try {
    const savedRevision = ioStore.projectRevision;
    const sledgeVersion = await getCurrentVersion();
    const data = await getPackedCurrentProject({ signal, onProgress: reportSaveProgress });
    writeStarted = true;
    reportSaveProgress('write', 0, 1);
    await writeProjectFile(selectedPath, data);
    signal?.throwIfAborted();
    reportSaveProgress('write', 1, 1);

    addRecentFile(pathToFileLocation(selectedPath));
    setSavedLocation(selectedPath);
    // @ts-ignore
    window.__PATH__ = selectedPath;
    applySaveToStores(sledgeVersion, savedRevision);
    const loc = pathToFileLocation(selectedPath);
    if (loc) eventBus.emit('project:saved', { location: loc });

    logUserSuccess('project saved.', { label: LOG_LABEL, persistent: true });
    return 'saved';
  } catch (error) {
    if (handleSaveAborted(error, signal, LOG_LABEL)) return 'cancelled';
    return reportSaveFailure(error, { details: [selectedPath] });
  }
}

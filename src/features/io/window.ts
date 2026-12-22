import { fitCanvasInVisibleArea } from '~/features/canvas';
import { IMPORTABLE_FILE_EXTENSIONS, isImportableFile, isSledgeProjectFile, OPENABLE_FILE_EXTENSIONS } from '~/features/io/Extensions';
import { logUserError, logUserWarn } from '~/features/log/service';
import { globalConfig } from '~/stores/GlobalStores';
import { FileLocation } from '~/types/FileLocation';
import { loadImageData } from '~/utils/DataUtils';
import { normalizeJoin } from '~/utils/FileUtils';
import { core, dialog, path } from '~/utils/platform';
import { openEditorWindow } from '~/utils/WindowUtils';
import { InitialLoadRequest, loadProject } from './project/ProjectLoader';

const LOG_LABEL = 'FileOpen';

const loadInCurrentTab = async (request: InitialLoadRequest): Promise<boolean> => {
  const result = await loadProject(request);
  if (result.ok) {
    fitCanvasInVisibleArea();
    return true;
  }
  logUserError(`load failed.\n${result.error?.detail ?? 'unknown error'}`, { label: LOG_LABEL, persistent: true });
  return false;
};

export async function openNewEditorWindow(request: InitialLoadRequest) {
  if (!core.isTauri()) {
    await loadInCurrentTab(request);
    return;
  }
  await openEditorWindow({ loadRequest: request });
}

export async function openNewProject() {
  await openNewEditorWindow({ type: 'new', option: { ...globalConfig.default.canvasSize } });
}

export async function openNewProjectWithClipboard() {
  await openNewEditorWindow({ type: 'clipboard', option: { name: 'from clipboard' } });
}

export async function openExistingProject(pathOrLocation: FileLocation | string) {
  if (!core.isTauri()) {
    logUserWarn('Open by local path is not available in browser. Use Open file.', { label: LOG_LABEL });
    return;
  }
  if (typeof pathOrLocation === 'string') {
    await openEditorWindow({ loadRequest: { type: 'path', option: { path: pathOrLocation } } });
  } else {
    if (!pathOrLocation.path || !pathOrLocation.name) return;
    const fullpath = normalizeJoin(pathOrLocation.path, pathOrLocation.name);
    await openEditorWindow({ loadRequest: { type: 'path', option: { path: fullpath } } });
  }
}

export async function openNewFile(): Promise<string | undefined> {
  const home = await path.homeDir();
  const file = await dialog.open({
    multiple: false,
    directory: false,
    defaultPath: normalizeJoin(home, 'sledge'),
    filters: [
      {
        name: 'all files.',
        extensions: [...OPENABLE_FILE_EXTENSIONS],
      },
      {
        name: 'sledge files.',
        extensions: ['sledge'],
      },
      {
        name: 'image files.',
        extensions: [...IMPORTABLE_FILE_EXTENSIONS],
      },
    ],
  });

  if (!file) {
    logUserWarn('file not selected.', { label: LOG_LABEL });
    return undefined;
  }

  return file.toString();
}

const pickBrowserFile = async (): Promise<File | undefined> => {
  return await new Promise<File | undefined>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = OPENABLE_FILE_EXTENSIONS.map((ext) => `.${ext}`).join(',');
    input.onchange = () => {
      const file = input.files?.[0];
      resolve(file ?? undefined);
      input.remove();
    };
    input.oncancel = () => {
      resolve(undefined);
      input.remove();
    };
    input.click();
  });
};

const buildBrowserLoadRequest = async (file: File): Promise<InitialLoadRequest | undefined> => {
  if (isSledgeProjectFile(file.name)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { type: 'projectObj', option: { project: bytes } };
  }

  if (isImportableFile(file.name)) {
    const bitmap = await createImageBitmap(file);
    try {
      const imageData = await loadImageData(bitmap);
      return {
        type: 'image',
        option: {
          name: file.name,
          buffer: new Uint8ClampedArray(imageData.data),
          width: imageData.width,
          height: imageData.height,
        },
      };
    } finally {
      bitmap.close();
    }
  }

  return undefined;
};

export const openProjectWithExplorer = async () => {
  if (!core.isTauri()) {
    const file = await pickBrowserFile();
    if (!file) {
      logUserWarn('file not selected.', { label: LOG_LABEL });
      return;
    }
    const request = await buildBrowserLoadRequest(file);
    if (!request) {
      logUserWarn('selected file type is not supported.', { label: LOG_LABEL });
      return;
    }
    await loadInCurrentTab(request);
    return;
  }

  const filePath = await openNewFile();
  if (filePath !== undefined) {
    await openNewEditorWindow({ type: 'path', option: { path: filePath } });
  }
};

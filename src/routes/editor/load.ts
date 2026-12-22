import { decode as decodeBase64 } from 'base64-arraybuffer';
import { isSledgeProjectFile } from '~/features/io/Extensions';
import type { InitialLoadRequest } from '~/features/io/project/ProjectLoader';
import { ErrorTypes, InitialLoadTypes, type LoadError } from '~/features/io/types/LoadError';
import { EditorStateStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';
import { normalizeJoin, normalizePath } from '~/utils/FileUtils';
import { packr } from '~/utils/msgpackr';

/**
 * @description Get the initial load type and request from window globals or saved editor state.
 */
export async function getInitialLoadRequest(editorState: EditorStateStore): Promise<{
  initialLoadType: InitialLoadTypes;
  request?: InitialLoadRequest;
  fatalError?: LoadError;
  targetPath?: string;
}> {
  try {
    // @ts-ignore
    const osOpenPath = window.__PATH__;
    if (osOpenPath) {
      const isProject = isSledgeProjectFile(osOpenPath);
      const normalizedPath = normalizePath(osOpenPath);
      return {
        initialLoadType: isProject ? InitialLoadTypes.PATH_PROJECT : InitialLoadTypes.PATH_IMAGE_PROJECT,
        request: { type: 'path', option: { path: normalizedPath } },
        targetPath: normalizedPath,
      };
    }

    let request: InitialLoadRequest | undefined = undefined;

    // @ts-ignore
    const base64MsgpackrLoadRequest = window.__BASE64_MSGPACKR_LOAD_REQUEST__;
    if (base64MsgpackrLoadRequest && typeof base64MsgpackrLoadRequest === 'string') {
      const packedRequest = decodeBase64(base64MsgpackrLoadRequest);
      if (packedRequest) {
        const unpacked = packr.unpack(new Uint8Array(packedRequest));
        if (unpacked) request = unpacked as InitialLoadRequest;
      }
    }

    if (request) {
      switch (request.type) {
        case 'path': {
          const isProject = isSledgeProjectFile(request.option.path);
          const normalizedPath = normalizePath(request.option.path);
          return {
            initialLoadType: isProject ? InitialLoadTypes.PATH_PROJECT : InitialLoadTypes.PATH_IMAGE_PROJECT,
            request: { type: 'path', option: { path: normalizedPath } },
            targetPath: normalizedPath,
          };
        }
        case 'new':
          return {
            initialLoadType: InitialLoadTypes.NEW_PROJECT,
            request,
          };
        case 'projectObj':
        case 'image':
          return {
            initialLoadType: InitialLoadTypes.UNKNOWN,
            request,
          };
        case 'clipboard':
          return {
            initialLoadType: InitialLoadTypes.IMAGE_CLIPBOARD,
            request,
          };
      }
    }

    const lastLocation = editorState?.lastPath;
    if (globalConfig.default.open === 'last' && lastLocation && lastLocation.path && lastLocation.name) {
      const lastPath = normalizeJoin(lastLocation.path, lastLocation.name);
      const isProject = isSledgeProjectFile(lastPath);
      return {
        initialLoadType: isProject ? InitialLoadTypes.PATH_PROJECT_LAST : InitialLoadTypes.PATH_IMAGE_PROJECT_LAST,
        request: { type: 'path', option: { path: lastPath } },
        targetPath: lastPath,
      };
    }

    return {
      initialLoadType: InitialLoadTypes.NEW_PROJECT_FALLBACK,
      request: { type: 'new', option: { ...globalConfig.default.canvasSize } },
    };
  } catch (e) {
    return {
      initialLoadType: InitialLoadTypes.UNKNOWN,
      request: undefined,
      fatalError: {
        type: ErrorTypes.UNKNOWN_ERROR,
        detail: `Unknown error while initial project load: ${e}`,
        stacktrace: e instanceof Error ? e.stack : undefined,
      },
    };
  }
}

import { css } from '@acab/ecsstatic';
import { color } from '@sledge-pdm/ui';
import { onCleanup, onMount, Show } from 'solid-js';
import CanvasArea from '~/components/canvas/CanvasArea';
import BottomBar from '~/components/global/BottomBar';
import Loading from '~/components/global/common/Loading';
import BusyDialog from '~/components/global/dialog/busy/BusyDialog';
import ColorSelectionDialogHost from '~/components/global/dialog/color_selection/ColorSelectionDialogHost';
import FloatingController from '~/components/global/floating_controller/FloatingController';
import SideSectionControls from '~/components/section/SideSectionControls';
import { isBusy } from '~/features/busy';
import { fitCanvasInVisibleArea } from '~/features/canvas';
import { addImagesFromFiles, addImagesFromLocal } from '~/features/images';
import ClipboardListener from '~/features/io/clipboard/ClipboardListener';
import { loadGlobalConfig } from '~/features/io/config/load';
import { loadEditorState } from '~/features/io/editor/load';
import { saveEditorStateImmediate } from '~/features/io/editor/save';
import { isImportableFile, isSledgeProjectFile } from '~/features/io/Extensions';
import KeyListener from '~/features/io/KeyListener';
import { loadProject } from '~/features/io/project/ProjectLoader';
import { ErrorTypes, InitialLoadTypes } from '~/features/io/types/LoadError';
import { logUserWarn } from '~/features/log/service';
import { handleCloseRequest } from '~/routes/editor/close';
import { getInitialLoadRequest } from '~/routes/editor/load';
import { reportInitialLoadError, reportLoadTimeout } from '~/routes/editor/loadError';
import { appearanceStore, EditorStateStore, ioStore, setIOStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';
import { flexCol, pageRoot } from '~/styles/styles';
import { pathToFileLocation } from '~/utils/FileUtils';
import { window as platformWindow, UnlistenFn } from '~/utils/platform';
import { safeInvoke } from '~/utils/TauriUtils';
import { showMainWindow } from '~/utils/WindowUtils';
import { disposeCanvasRenderer } from '~/webgl/CanvasRenderer';

const mainContainer = css`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
`;
const mainContent = css`
  display: flex;
  flex-direction: row;
  flex-grow: 1;
  height: 100%;
  width: 100%;
`;

/**
 * the loads below run before the editor exists - the window is showing its loading screen, and there is
 * nothing for an exclusive period to hold back. taking one here would only put the busy modal on top of
 * that screen, so these opt out of it. every load after startup goes through the normal, exclusive path.
 */
const STARTUP_LOAD = { busy: 'skip' } as const;

export default function Editor() {
  let unlisten: UnlistenFn | undefined;
  let cleanedUp = false;

  const stopCloseListener = () => {
    unlisten?.();
    unlisten = undefined;
  };

  // throwable
  const loadConfigs = async (): Promise<EditorStateStore> => {
    const { error: configError } = await loadGlobalConfig();
    const { store: editorStateStore, error: editorStateError } = await loadEditorState();

    // report error to be reported
    // TODO: Config系はエラー複雑めなのでおそらくerror.detailsを用いる。フォールバックがあった＋それを通知したい場合はloadXXXのerrorにそれを含めておくこと
    if (configError?.type === ErrorTypes.UNKNOWN_ERROR || configError?.type === ErrorTypes.FAILED_LOAD_RUNTIME) {
      await reportInitialLoadError(InitialLoadTypes.GLOBAL_CONFIG, configError, undefined);
    }
    if (editorStateError?.type === ErrorTypes.UNKNOWN_ERROR || editorStateError?.type === ErrorTypes.FAILED_LOAD_RUNTIME) {
      await reportInitialLoadError(InitialLoadTypes.EDITOR_STATE, editorStateError, undefined);
    }

    return editorStateStore;
  };

  // Not throwable / return if loading itself was OK or not
  const loadInitialProject = async (editorState: EditorStateStore): Promise<boolean> => {
    const { initialLoadType, request, fatalError, targetPath } = await getInitialLoadRequest(editorState);

    if (targetPath) setIOStore('loadingTargetPath', pathToFileLocation(targetPath));

    if (!request) {
      await reportInitialLoadError(initialLoadType, fatalError, undefined, targetPath);
    } else {
      // For path-based loads, pre-check accessibility with a 5s timeout before
      // attempting any blocking file I/O. This prevents the window from freezing
      // when the target file is on an unavailable network drive.
      if (targetPath) {
        const accessible = await safeInvoke<boolean>('check_file_accessible', {
          path: targetPath,
          timeoutMs: 5000,
        }).catch(() => true); // command error → assume accessible, let normal load handle it

        if (accessible === false) {
          if (initialLoadType === InitialLoadTypes.PATH_PROJECT_LAST || initialLoadType === InitialLoadTypes.PATH_IMAGE_PROJECT_LAST) {
            setIOStore('savedLocation', { path: undefined, name: undefined });
            await saveEditorStateImmediate(['lastPath']);
          }
          await reportLoadTimeout(targetPath);
          const fallbackResult = await loadProject({ type: 'new', option: { ...globalConfig.default.canvasSize } }, STARTUP_LOAD);
          return fallbackResult.ok;
        }
      }

      const result = await loadProject(request, STARTUP_LOAD);
      if (result.ok) {
        return true;
      } else {
        switch (initialLoadType) {
          case InitialLoadTypes.PATH_PROJECT_LAST:
          case InitialLoadTypes.PATH_IMAGE_PROJECT_LAST:
            // Remove lastPath(ioStore.savedLocation) from editorState when failed to load last project.
            setIOStore('savedLocation', { path: undefined, name: undefined });
            await saveEditorStateImmediate(['lastPath']);
          case InitialLoadTypes.PATH_PROJECT:
          case InitialLoadTypes.PATH_IMAGE_PROJECT:
            const fallbackResult = await loadProject({ type: 'new', option: { ...globalConfig.default.canvasSize } }, STARTUP_LOAD);
            if (fallbackResult.ok) {
              await reportInitialLoadError(initialLoadType, result.error, undefined, targetPath);
              return true;
            } else {
              await reportInitialLoadError(InitialLoadTypes.NEW_PROJECT_FALLBACK, result.error, initialLoadType, targetPath);
            }
            break;
          default:
            await reportInitialLoadError(initialLoadType, result.error, undefined, targetPath);
            break;
        }
      }
    }

    return false;
  };

  onMount(async () => {
    const fn = await platformWindow.getCurrentWindow().onCloseRequested(handleCloseRequest);
    if (cleanedUp) {
      fn();
      return;
    }
    unlisten = fn;
    setIOStore('isInInitialLoading', true);
    await showMainWindow();

    let editorState: EditorStateStore;
    try {
      editorState = await loadConfigs();
    } catch (e) {
      stopCloseListener();
      await reportInitialLoadError(InitialLoadTypes.UNKNOWN, {
        type: ErrorTypes.UNKNOWN_ERROR,
        detail: `Unknown error while initial config load.\n${e}`,
        stacktrace: e instanceof Error ? e.stack : undefined,
      });
      return;
    }
    try {
      const isOK = await loadInitialProject(editorState);
      if (isOK) {
        fitCanvasInVisibleArea();
      }
    } catch (e) {
      stopCloseListener();
      await reportInitialLoadError(InitialLoadTypes.UNKNOWN, {
        type: ErrorTypes.UNKNOWN_ERROR,
        detail: `Unknown error while initial project load.\n${e}`,
        stacktrace: e instanceof Error ? e.stack : undefined,
      });
      return;
    } finally {
      setIOStore('isInInitialLoading', false);
      setIOStore('loadingTargetPath', undefined);
    }
  });

  onCleanup(() => {
    cleanedUp = true;
    stopCloseListener();
    disposeCanvasRenderer();
    if (import.meta.hot) {
      window.location.reload();
    }
  });

  const isFileDrag = (event: DragEvent) => {
    const types = event.dataTransfer?.types;
    if (!types) return false;
    return Array.from(types).includes('Files');
  };

  const handleFileDrop = async (event: DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    // the import would be turned down by its own exclusion anyway, but a drop that reached here would also
    // have moved focus out of the modal. nothing is taken from the drop at all.
    if (isBusy()) return;

    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length === 0) return;

    const imageFiles = files.filter((file) => isImportableFile(file.name));
    const projectFiles = files.filter((file) => isSledgeProjectFile(file.name));
    if (projectFiles.length > 0) {
      logUserWarn('Drag&drop-ing sledge files is not supported. Open from explorer instead.', { label: 'ProjectImport' });
    }

    const filesWithPath = imageFiles.filter((file) => Boolean((file as { path?: string }).path));
    if (filesWithPath.length > 0) {
      await addImagesFromLocal(filesWithPath.map((file) => (file as { path?: string }).path!).filter(Boolean));
    }

    const filesWithoutPath = imageFiles.filter((file) => !(file as { path?: string }).path);
    if (filesWithoutPath.length > 0) {
      await addImagesFromFiles(filesWithoutPath);
    }
  };

  return (
    <Show when={ioStore ? !ioStore.isInInitialLoading : false} fallback={<Loading />}>
      <div
        class={pageRoot}
        onDragOver={(e) => {
          if (isBusy()) return;
          if (isFileDrag(e)) e.preventDefault();
        }}
        onDrop={handleFileDrop}
      >
        <div class={mainContainer}>
          <div class={mainContent}>
            <SideSectionControls side='leftSide' />

            <div class={flexCol} style={{ 'flex-grow': 1, position: 'relative' }}>
              <div style={{ 'flex-grow': 1, 'background-color': color.canvasArea }}>
                <CanvasArea />
              </div>
            </div>

            <SideSectionControls side='rightSide' />
          </div>

          <BottomBar />
        </div>

        <Show when={appearanceStore.floatingController}>
          <FloatingController />
        </Show>

        <KeyListener />
        <ClipboardListener />
        <ColorSelectionDialogHost />
        {/* scoped to this pane: the title bar above it stays live and disables itself. */}
        <BusyDialog />
      </div>
    </Show>
  );
}

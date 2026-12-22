import { project } from '~/engine';
import { interactStore } from '~/stores/EditorStores';
import { globalConfig } from '~/stores/GlobalStores';
import { core, os } from '~/utils/platform';
import { safeInvoke } from '~/utils/TauriUtils';
import { getCurrentVersion } from '~/utils/VersionUtils';
import { canvasRenderer, getWebGLContext } from '~/webgl/CanvasRenderer';
import { perfCollector } from './PerfCollector';
import type { ProcessMemoryInfo } from './types';

let initialized = false;

export async function fetchProcessMemory(): Promise<ProcessMemoryInfo | null> {
  if (!core.isTauri()) return null;
  try {
    const res = await safeInvoke<ProcessMemoryInfo>('get_process_memory');
    return res ?? null;
  } catch {
    return null;
  }
}

export function initPerfRuntimeBridge(): void {
  if (initialized) return;
  initialized = true;

  perfCollector.setProvider({
    getAppVersion: () => getCurrentVersion(),
    getProcessMemory: () => fetchProcessMemory(),
    getGLContext: () => getWebGLContext(),
    getGpuCacheStats: () => {
      if (!canvasRenderer || canvasRenderer.isDisposed() || canvasRenderer.isContextLost()) return null;
      return canvasRenderer.getCompositor().getCacheStats();
    },
    getGpuCacheMode: () => {
      if (!canvasRenderer || canvasRenderer.isDisposed()) return 'unknown';
      return 'array-atlas';
    },
    getTileStoreStats: () => project.getStats(),
    getDocumentContext: () => {
      const layers = project.layers.list;
      let visibleLayers = 0;
      for (const l of layers) {
        if (l.visible) visibleLayers++;
      }
      return {
        canvasW: project.canvas.width,
        canvasH: project.canvas.height,
        layerCount: layers.length,
        visibleLayers,
        selectionActive: project.selection.hasSelection,
        zoom: interactStore.zoom,
      };
    },
    getConfigSnapshot: () => ({
      targetFPS: Number(globalConfig.performance.targetFPS) || 60,
      canvasRenderingMode: globalConfig.performance.canvasRenderingMode,
      useRawMove: globalConfig.editor.useRawMove,
    }),
    getRuntimePlatform: () => {
      try {
        return os.platform();
      } catch {
        return 'unknown';
      }
    },
  });

  perfCollector.setEnabled(globalConfig.debug.showPerformanceMonitor);
  if (import.meta.env.DEV || import.meta.env.VITE_ENABLE_PERF_BENCH === '1') {
    void import('./benchRunner').then((mod) => {
      mod.installPerfBenchHook();
    });
  }
}

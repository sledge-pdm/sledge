import { encode as encodeBase64 } from 'base64-arraybuffer';
import type { InitialLoadRequest } from '~/features/io/project/ProjectLoader';
import { pushCriticalError } from '~/features/log/criticalError';
import { logSystemInfo } from '~/features/log/service';
import { safeInvoke } from './TauriUtils';
import { packr } from './msgpackr';
import { core, window as platformWindow } from './platform';

export function zoomForIntegerize(dpr: number) {
  const n = Math.round(dpr - 0.01);
  return n / dpr;
}

export type WindowKind = 'start' | 'editor' | 'settings' | 'about';

export async function openWindow(kind: Exclude<WindowKind, 'editor'>): Promise<void> {
  if (!core.isTauri()) {
    window.location.assign(`/${kind}`);
    return;
  }

  const parent = kind === 'settings' || kind === 'about' ? platformWindow.getCurrentWindow().label : undefined;
  return safeInvoke('open_window', {
    kind,
    options: {
      // all options undefined except parent
      parent,
    },
  });
}

export function getBase64MsgpackrRequest(request: InitialLoadRequest): string | undefined {
  const packed = packr.pack(request);
  if (packed) {
    return encodeBase64(new Uint8Array(packed).buffer);
  }
  return undefined;
}

export async function openEditorWindow(options: {
  loadRequest?: InitialLoadRequest;
  query?: string;
  openPath?: string;
  initializationScript?: string;
}): Promise<void> {
  if (!core.isTauri()) {
    return;
  }

  let base64MsgpackrReq: string | undefined;
  if (options.loadRequest) {
    base64MsgpackrReq = getBase64MsgpackrRequest(options.loadRequest);
  }

  return safeInvoke('open_window', {
    kind: 'editor',
    options: {
      ...options,
      base64_msgpackr_load_request: base64MsgpackrReq,
      parent: undefined,
    },
  });
}

export async function openDevTools(windowLabel: string): Promise<void> {
  if (!windowLabel) return;
  if (!import.meta.env.DEV) return;
  if (!core.isTauri()) return;
  await safeInvoke('open_devtools_window', { windowLabel });
}

export function reportCriticalError(e: unknown): void {
  pushCriticalError(e);
}

export async function showMainWindow() {
  if (!core.isTauri()) return;

  const windowLabel = platformWindow.getCurrentWindow().label;
  await safeInvoke('show_main_window', { windowLabel });
  logSystemInfo('🌐 [PERF] Window transition completed', { label: 'WindowUtils', debugOnly: true });
}

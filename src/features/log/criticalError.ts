import { createSignal } from 'solid-js';
import { logSystemError } from '~/features/log/service';

export interface CriticalErrorNotice {
  id: number;
  dedupKey: string;
  message: string;
  stack?: string;
  count: number;
  isDynamicImportError: boolean;
}

const MAX_NOTICES = 3;
const DYNAMIC_IMPORT_ERROR_RE =
  /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module/i;

const [notices, setNotices] = createSignal<CriticalErrorNotice[]>([]);
let nextNoticeId = 1;

export const criticalErrorNotices = notices;

export function isDynamicImportErrorMessage(message: string): boolean {
  return DYNAMIC_IMPORT_ERROR_RE.test(message);
}

export function normalizeCriticalErrorDedupKey(message: string): string {
  // Vite HMR appends `?t=<timestamp>` on each retry; collapse retries of the same module into one notice.
  return message.replace(/([?&])t=\d+/g, '$1t=*').trim();
}

export function pushCriticalError(error: unknown): void {
  const message = (error instanceof Error ? error.message : String(error)) || '<No message available>';
  const stack = error instanceof Error ? error.stack : undefined;
  const dedupKey = normalizeCriticalErrorDedupKey(message);
  const isDynamicImportError = isDynamicImportErrorMessage(message);

  logSystemError('Critical runtime error.', {
    label: 'RuntimeError',
    details: [{ message, stack }],
  });

  setNotices((prev) => {
    const existingIndex = prev.findIndex((item) => item.dedupKey === dedupKey);
    if (existingIndex >= 0) {
      const existing = prev[existingIndex];
      const updated: CriticalErrorNotice = {
        ...existing,
        message,
        stack,
        count: existing.count + 1,
      };
      return [updated, ...prev.slice(0, existingIndex), ...prev.slice(existingIndex + 1)];
    }

    const next: CriticalErrorNotice = {
      id: nextNoticeId++,
      dedupKey,
      message,
      stack,
      count: 1,
      isDynamicImportError,
    };
    return [next, ...prev].slice(0, MAX_NOTICES);
  });
}

export function dismissCriticalError(id: number): void {
  setNotices((prev) => prev.filter((item) => item.id !== id));
}

export function clearDynamicImportErrors(): void {
  setNotices((prev) => prev.filter((item) => !item.isDynamicImportError));
}

export function clearCriticalErrors(): void {
  setNotices([]);
}

if (import.meta.env.DEV && import.meta.hot) {
  import.meta.hot.on('vite:afterUpdate', () => {
    clearDynamicImportErrors();
  });
}

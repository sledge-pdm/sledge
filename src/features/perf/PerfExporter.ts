import { logSystemError, logUserError, logUserSuccess } from '~/features/log/service';
import { normalizeJoin, pathToFileLocation } from '~/utils/FileUtils';
import { revealInFileBrowser } from '~/utils/NativeOpener';
import { core, dialog, fs, path } from '~/utils/platform';
import { formatTimestampForFile, sanitizePerfLabel } from './stats';
import type { PerfLogDocument } from './types';

const LOG_LABEL = 'PerfExporter';

export interface PerfSaveResult {
  saved: boolean;
  cancelled?: boolean;
  path?: string;
}

export function buildPerfLogFileName(doc: PerfLogDocument): string {
  const ts = formatTimestampForFile(new Date(doc.startedAtIso));
  const safeLabel = sanitizePerfLabel(doc.label);
  const labelPart = safeLabel ? `_${safeLabel}` : '';
  return `perf_${ts}_${doc.trigger}${labelPart}.perf.json`;
}

export async function getDefaultPerfLogsDir(): Promise<string> {
  const base = await path.appDataDir();
  return normalizeJoin(base, 'perf-logs');
}

export async function ensureDefaultPerfLogsDir(): Promise<string> {
  const dir = await getDefaultPerfLogsDir();
  if (!(await fs.exists(dir))) {
    await fs.mkdir(dir, { recursive: true });
  }
  return dir;
}

export async function savePerfDocumentWithDialog(doc: PerfLogDocument): Promise<PerfSaveResult> {
  const fileName = buildPerfLogFileName(doc);
  const json = JSON.stringify(doc);

  if (!core.isTauri()) {
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      logUserSuccess(`performance log downloaded (${fileName}).`, { label: LOG_LABEL });
      return { saved: true, path: fileName };
    } catch (error) {
      logSystemError('Failed to download performance log.', { label: LOG_LABEL, details: [error] });
      logUserError('failed to export performance log.', { label: LOG_LABEL });
      return { saved: false };
    }
  }

  try {
    const defaultDir = await ensureDefaultPerfLogsDir();
    const defaultPath = normalizeJoin(defaultDir, fileName);
    const selected = await dialog.save({
      title: 'save performance log',
      defaultPath,
      canCreateDirectories: true,
      filters: [{ name: 'Sledge Performance Log', extensions: ['json'] }],
    });

    if (typeof selected !== 'string' || !selected.trim()) {
      return { saved: false, cancelled: true };
    }

    await fs.writeTextFile(selected, json);
    logUserSuccess(`performance log saved.`, { label: LOG_LABEL });
    return { saved: true, path: selected };
  } catch (error) {
    logSystemError('Failed to save performance log.', { label: LOG_LABEL, details: [error] });
    logUserError('failed to save performance log.', { label: LOG_LABEL });
    return { saved: false };
  }
}

export async function savePerfDocumentDirect(doc: PerfLogDocument, targetPath?: string): Promise<PerfSaveResult> {
  if (!core.isTauri()) {
    return { saved: false };
  }

  try {
    let resolvedPath: string;
    if (typeof targetPath === 'string' && targetPath.trim()) {
      resolvedPath = targetPath.trim();
      const parentDir = pathToFileLocation(resolvedPath)?.path;
      if (parentDir && !(await fs.exists(parentDir))) {
        await fs.mkdir(parentDir, { recursive: true });
      }
    } else {
      const defaultDir = await ensureDefaultPerfLogsDir();
      resolvedPath = normalizeJoin(defaultDir, buildPerfLogFileName(doc));
    }

    await fs.writeTextFile(resolvedPath, JSON.stringify(doc));
    return { saved: true, path: resolvedPath };
  } catch (error) {
    logSystemError('Failed to directly save performance log.', { label: LOG_LABEL, details: [error] });
    return { saved: false };
  }
}

export async function openPerfLogsDirectory(): Promise<void> {
  if (!core.isTauri()) return;
  try {
    const dir = await ensureDefaultPerfLogsDir();
    await revealInFileBrowser(dir);
  } catch (error) {
    logSystemError('Failed to open performance logs folder.', { label: LOG_LABEL, details: [error] });
    logUserError('failed to open performance logs folder.', { label: LOG_LABEL });
  }
}

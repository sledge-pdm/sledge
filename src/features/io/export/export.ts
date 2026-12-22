import { exportToBlob } from '~/features/io/export/exporter';
import { EXPORT_TYPES, ExportableTypes } from '~/features/io/export/types';
import { allLayers } from '~/features/layer';
import { logSystemError, logUserError, logUserSuccess, logUserWarn } from '~/features/log/service';
import { perfCollector } from '~/features/perf';
import { FileLocation } from '~/types/FileLocation';
import { downloadBlob } from '~/utils/DataUtils';
import { normalizeJoin } from '~/utils/FileUtils';
import { core, dialog, fs } from '~/utils/platform';

export interface CanvasExportOptions {
  perLayer: boolean;
  format: ExportableTypes;
  quality?: number; // jpeg/webp_lossy quality (0..1 or 0..100), ignored for png
  scale: number; // 1..10 etc.
}

const LOG_LABEL = 'ExportService';

export async function exportImage(folderPath: string | undefined, fileName: string, options: CanvasExportOptions): Promise<FileLocation | undefined> {
  const perfOp = perfCollector.beginOp({
    kind: 'io.export',
    category: 'io',
    mode: 'oneshot',
    params: {
      format: options.format,
      perLayer: options.perLayer,
      scale: options.scale,
      quality: options.quality ?? null,
    },
  });
  try {
    const ext = EXPORT_TYPES[options.format].fileExtension;
    const isTauri = core.isTauri();
    if (!options.perLayer) {
      // whole canvas export
      const tEnc0 = perfOp ? performance.now() : 0;
      const canvasBlob = await exportToBlob('canvas', options.format, { quality: options.quality, scale: options.scale });
      if (perfOp) {
        perfOp.addPhase('encode', performance.now() - tEnc0);
        perfOp.setParam('bytes', canvasBlob.size);
      }
      const tDisk0 = perfOp ? performance.now() : 0;
      const location = isTauri
        ? await saveBlobViaTauri(canvasBlob, folderPath, `${fileName}.${ext}`)
        : await saveBlobViaBrowser(canvasBlob, `${fileName}.${ext}`);
      if (perfOp) perfOp.addPhase('diskIo', performance.now() - tDisk0);
      if (location) {
        perfOp?.end('completed');
        logUserSuccess(`exported ${location.name}`, { label: LOG_LABEL, duration: 4000 });
        return location;
      }
      perfOp?.end('cancelled');
      return undefined;
    } else {
      const layers = allLayers();
      if (perfOp) perfOp.setParam('layerCount', layers.length);
      let totalBytes = 0;
      const tExport0 = perfOp ? performance.now() : 0;
      const layerLocations = await Promise.all(
        layers.map(async (layer) => {
          const layerBlob = await exportToBlob(layer, options.format, { quality: options.quality, scale: options.scale });
          totalBytes += layerBlob.size;
          return isTauri
            ? await saveBlobViaTauri(layerBlob, folderPath ? normalizeJoin(folderPath, fileName) : undefined, `${fileName}_${layer.name}.${ext}`)
            : await saveBlobViaBrowser(layerBlob, `${fileName}_${layer.name}.${ext}`);
        })
      );
      if (perfOp) {
        perfOp.addPhase('encodeAndDiskIo', performance.now() - tExport0);
        perfOp.setParam('bytes', totalBytes);
      }
      const exportedCount = layerLocations.filter(Boolean).length;
      if (exportedCount) {
        perfOp?.end('completed');
        logUserSuccess(isTauri ? `exported ${exportedCount} layer(s) to ${folderPath}` : `exported ${exportedCount} layer(s).`, {
          label: LOG_LABEL,
          duration: 4000,
        });
      } else {
        perfOp?.end('cancelled');
      }
      return {
        path: isTauri ? folderPath : undefined,
        name: fileName,
      };
    }
  } catch (error) {
    perfOp?.end('failed');
    logSystemError('export failed.', { label: LOG_LABEL, details: [error] });
    logUserError('export failed.', { label: LOG_LABEL });
    throw error;
  }
}

export async function saveBlobViaTauri(blob: Blob, folderPath: string | undefined, fileName = 'export.png'): Promise<FileLocation | undefined> {
  if (!folderPath) throw new Error('Export Error: output folder is required in Tauri runtime.');
  if (!(await fs.exists(folderPath))) {
    await fs.mkdir(folderPath, { recursive: true });
  }
  const filePath = normalizeJoin(folderPath, fileName);
  if (await fs.exists(filePath)) {
    const ok = await dialog.confirm(`File already exists:\n${filePath}\n\nOverwrite?`, {
      kind: 'info',
      okLabel: 'Overwrite',
      cancelLabel: 'Cancel',
      title: 'Export',
    });
    if (!ok) {
      logUserWarn('export cancelled.', { label: LOG_LABEL });
      return;
    }
  }

  const buf = new Uint8Array(await blob.arrayBuffer());
  await fs.writeFile(filePath, buf, {});
  return {
    path: folderPath,
    name: fileName,
  };
}

export async function saveBlobViaBrowser(blob: Blob, fileName = 'export.png'): Promise<FileLocation> {
  downloadBlob(blob, fileName);
  return {
    path: undefined,
    name: fileName,
  };
}

import { Exporter } from '~/features/io/export/exporter/Exporter';
import { JPEGExporter } from '~/features/io/export/exporter/JPEGExporter';
import { LosslessWebPExporter } from '~/features/io/export/exporter/LosslessWebPExporter';
import { LossyWebPExporter } from '~/features/io/export/exporter/LossyWebPExporter';
import { PNGExporter } from '~/features/io/export/exporter/PNGExporter';
import { SVGExporter } from '~/features/io/export/exporter/SVGExporter';
import { EXPORT_TYPES, ExportableTypes } from '~/features/io/export/types';
import { allLayers } from '~/features/layer';
import { logSystemError, logUserError, logUserSuccess, logUserWarn } from '~/features/log/service';
import { perfCollector } from '~/features/perf';
import { FileLocation } from '~/types/FileLocation';
import { normalizeJoin } from '~/utils/FileUtils';
import { core, dialog, fs } from '~/utils/platform';

export interface CanvasExportOptions {
  perLayer: boolean;
  format: ExportableTypes;
  quality?: number; // jpeg 時の品質 0～1, png のときは無視
  scale: number; // 1（そのまま）～10 など
}

const LOG_LABEL = 'ExportService';

const exporters = new Map<ExportableTypes, Exporter>([
  ['png', new PNGExporter()],
  ['jpeg', new JPEGExporter()],
  ['webp_lossless', new LosslessWebPExporter()],
  ['webp_lossy', new LossyWebPExporter()],
  ['svg', new SVGExporter()],
]);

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
    const exporter = exporters.get(options.format);
    if (!exporter) throw new Error('Export Error: Exporter not defined');
    const ext = EXPORT_TYPES[options.format].fileExtension;
    const isTauri = core.isTauri();
    if (!options.perLayer) {
      // whole canvas export
      const tEnc0 = perfOp ? performance.now() : 0;
      const canvasBlob: Blob = await exporter.canvasToBlob(options.quality, options.scale);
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
          const layerBlob = await exporter.layerToBlob(layer, options.quality, options.scale);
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
  await fs.writeFile(normalizeJoin(folderPath, fileName), buf, {});
  return {
    path: folderPath,
    name: fileName,
  };
}

export async function saveBlobViaBrowser(blob: Blob, fileName = 'export.png'): Promise<FileLocation> {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return {
    path: undefined,
    name: fileName,
  };
}

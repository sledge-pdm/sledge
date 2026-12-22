import { type NamedSnapshot, type Size2D } from '@sledge-pdm/engine';
import { project } from '~/engine';
import { runExclusive, type BusyMode } from '~/features/busy';
import { settleInFlightInteractions } from '~/features/canvas/interactionGuard';
import { logSystemError, logSystemWarn } from '~/features/log/service';
import { dialog } from '~/utils/platform';
import { calcThumbnailSize } from '~/utils/ThumbnailUtils';
import { canvasRenderer } from '~/webgl/CanvasRenderer';

function renderCurrentThumbnail(): { rgba: Uint8Array; size: Size2D } | undefined {
  try {
    const canvasSize: Size2D = project.canvas.size;
    const thumbSize = calcThumbnailSize(canvasSize.width, canvasSize.height);
    const includeBackground = canvasRenderer ? canvasRenderer.getIncludeBackground() : true;
    const rendered = project.canvas.renderThumbnailRgba(thumbSize, { includeBackground });
    if (!rendered) return undefined;
    return {
      rgba: new Uint8Array(rendered.rgba.buffer, rendered.rgba.byteOffset, rendered.rgba.byteLength),
      size: { width: rendered.width, height: rendered.height },
    };
  } catch (error) {
    logSystemWarn('Snapshot thumbnail generation failed.', { label: 'Snapshot', details: [error] });
    return undefined;
  }
}

export function createCurrentProjectSnapshot(name?: string): NamedSnapshot {
  try {
    const thumbnail = renderCurrentThumbnail();

    return project.snapshots.create({
      name,
      thumbnailRgba: thumbnail?.rgba,
      thumbnailSize: thumbnail?.size,
    });
  } catch (error) {
    logSystemError('Failed to create snapshot.', { label: 'Snapshot', details: [error] });
    throw new Error('Failed to create snapshot.');
  }
}

export async function registerCurrentProjectSnapshot(name?: string, options?: { busy?: BusyMode }): Promise<NamedSnapshot | undefined> {
  return await runExclusive(
    'snapshotCreate',
    async () => {
      settleInFlightInteractions();
      return createCurrentProjectSnapshot(name);
    },
    { mode: options?.busy ?? 'acquire' }
  );
}

export function addSnapshot(snapshot: NamedSnapshot) {
  project.snapshots.addRecord(snapshot);
}

export function overwriteSnapshotWithName(name: string, snapshot: NamedSnapshot) {
  project.snapshots.overwriteByName(name, snapshot);
}

export async function deleteSnapshot(snapshot: NamedSnapshot) {
  await runExclusive(
    'snapshotDelete',
    async () => {
      const confirmResult = await dialog.confirm(`Sure to delete snapshot "${snapshot.name}"?`, {
        cancelLabel: 'Cancel',
        okLabel: 'Delete',
        kind: 'info',
        title: 'Delete Snapshot',
      });

      if (!confirmResult) return;

      project.snapshots.delete(snapshot.id);
    },
    { deferDialog: true }
  );
}

export async function loadSnapshot(
  snapshot: NamedSnapshot,
  option?: {
    backup?: boolean;
  }
) {
  await runExclusive(
    'snapshotLoad',
    async (handle) => {
      settleInFlightInteractions();

      let backupThumbnail: { rgba: Uint8Array; size: Size2D } | undefined;
      if (option?.backup) {
        handle.presentDialog();
        backupThumbnail = renderCurrentThumbnail();
      } else {
        const confirmResult = await dialog.confirm(
          `Sure to load snapshot "${snapshot.name}"?
This will NOT backup your current state (unless you did manually backup.)`,
          {
            cancelLabel: 'Cancel',
            okLabel: 'Discard and Load',
            kind: 'info',
            title: 'Load Snapshot',
          }
        );

        if (!confirmResult) return;
        handle.presentDialog();
      }

      project.snapshots.restore(snapshot.id, {
        backup: option?.backup,
        backupThumbnail,
      });
    },
    { deferDialog: true }
  );
}

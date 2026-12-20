import { NamedSnapshotV3, Size2D } from '@sledge-pdm/core';
import { projectSession } from '~/engine';
import { runExclusive, type BusyMode } from '~/features/busy';
import { canvasThumbnailGenerator } from '~/features/canvas/CanvasThumbnailGenerator';
import { finalizeEditSessions } from '~/features/edit_session';
import { logSystemError } from '~/features/log/service';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { dialog } from '~/utils/platform';
import { calcThumbnailSize } from '~/utils/ThumbnailUtils';
import { updateFrascoCanvas } from '~/webgl/service';

/**
 * Create a zero-copy V3 snapshot of the current ProjectStateV3 + thumbnail blob.
 * Works identically in Tauri desktop and browser runtimes without disk I/O.
 */
export async function createCurrentProjectSnapshot(name?: string): Promise<NamedSnapshotV3> {
  try {
    const canvasSize: Size2D = { ...projectStore.canvas.size };
    const thumbSize = calcThumbnailSize(canvasSize.width, canvasSize.height);
    const thumbnailImageData = canvasThumbnailGenerator.generateCanvasThumbnail(thumbSize.width, thumbSize.height);

    const thumbnailRgba = thumbnailImageData
      ? new Uint8Array(thumbnailImageData.data.buffer, thumbnailImageData.data.byteOffset, thumbnailImageData.data.byteLength)
      : undefined;

    return projectSession.createSnapshot({
      name,
      thumbnailRgba,
      thumbnailSize: thumbnailImageData ? { width: thumbnailImageData.width, height: thumbnailImageData.height } : undefined,
    });
  } catch (error) {
    logSystemError('Failed to create snapshot.', { label: 'Snapshot', details: [error] });
    throw new Error('スナップショットの作成に失敗しました');
  }
}

export async function registerCurrentProjectSnapshot(name?: string, options?: { busy?: BusyMode }): Promise<NamedSnapshotV3 | undefined> {
  return await runExclusive(
    'snapshotCreate',
    async () => {
      finalizeEditSessions();
      return await createCurrentProjectSnapshot(name);
    },
    { mode: options?.busy ?? 'acquire' }
  );
}

export function addSnapshot(snapshot: NamedSnapshotV3) {
  projectSession.addSnapshotRecord(snapshot);
}

export function overwriteSnapshotWithName(name: string, snapshot: NamedSnapshotV3) {
  projectSession.overwriteSnapshotByName(name, snapshot);
}

export async function deleteSnapshot(snapshot: NamedSnapshotV3) {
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

      projectSession.deleteSnapshot(snapshot.id);
    },
    { deferDialog: true }
  );
}

export async function loadSnapshot(
  snapshot: NamedSnapshotV3,
  option?: {
    backup?: boolean;
  }
) {
  await runExclusive(
    'snapshotLoad',
    async (handle) => {
      finalizeEditSessions();

      let backupThumb: { rgba: Uint8Array; size: Size2D } | undefined;
      if (option?.backup) {
        handle.presentDialog();
        const canvasSize: Size2D = { ...projectStore.canvas.size };
        const thumbSize = calcThumbnailSize(canvasSize.width, canvasSize.height);
        const img = canvasThumbnailGenerator.generateCanvasThumbnail(thumbSize.width, thumbSize.height);
        if (img) {
          backupThumb = {
            rgba: new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength),
            size: { width: img.width, height: img.height },
          };
        }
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

      projectSession.restoreSnapshot(snapshot.id, {
        backup: option?.backup,
        backupThumb,
      });
      updateFrascoCanvas('snapshot loaded');
    },
    { deferDialog: true }
  );
}

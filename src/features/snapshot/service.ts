import { type NamedSnapshot, type Size2D } from '@sledge-pdm/engine';
import { finalizeActiveFrameInteractions } from '~/components/canvas/overlays/OnCanvasFrameInteract';
import { finalizeActiveStroke, project } from '~/engine';
import { runExclusive, type BusyMode } from '~/features/busy';
import { canvasThumbnailGenerator } from '~/features/canvas/CanvasThumbnailGenerator';
import { logSystemError } from '~/features/log/service';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { dialog } from '~/utils/platform';
import { calcThumbnailSize } from '~/utils/ThumbnailUtils';
import { requestCanvasRender } from '~/webgl/service';

function settleInFlightInteractions(): void {
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (active instanceof HTMLElement && isEditableElement(active)) {
    active.blur();
  }
  finalizeActiveStroke();
  if (floatingMoveManager.isMoving()) {
    floatingMoveManager.commit();
  }
  finalizeActiveFrameInteractions();
}

function isEditableElement(element: HTMLElement): boolean {
  const tagName = element.tagName.toLowerCase();
  return tagName === 'input' || tagName === 'textarea' || tagName === 'select' || element.isContentEditable;
}

export async function createCurrentProjectSnapshot(name?: string): Promise<NamedSnapshot> {
  try {
    const canvasSize: Size2D = { ...projectStore.canvas.size };
    const thumbSize = calcThumbnailSize(canvasSize.width, canvasSize.height);
    const thumbnailImageData = canvasThumbnailGenerator.generateCanvasThumbnail(thumbSize.width, thumbSize.height);

    const thumbnailRgba = thumbnailImageData
      ? new Uint8Array(thumbnailImageData.data.buffer, thumbnailImageData.data.byteOffset, thumbnailImageData.data.byteLength)
      : undefined;

    return project.snapshots.create({
      name,
      thumbnailRgba,
      thumbnailSize: thumbnailImageData ? { width: thumbnailImageData.width, height: thumbnailImageData.height } : undefined,
    });
  } catch (error) {
    logSystemError('Failed to create snapshot.', { label: 'Snapshot', details: [error] });
    throw new Error('スナップショットの作成に失敗しました');
  }
}

export async function registerCurrentProjectSnapshot(name?: string, options?: { busy?: BusyMode }): Promise<NamedSnapshot | undefined> {
  return await runExclusive(
    'snapshotCreate',
    async () => {
      settleInFlightInteractions();
      return await createCurrentProjectSnapshot(name);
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
        const canvasSize: Size2D = { ...projectStore.canvas.size };
        const thumbSize = calcThumbnailSize(canvasSize.width, canvasSize.height);
        const img = canvasThumbnailGenerator.generateCanvasThumbnail(thumbSize.width, thumbSize.height);
        if (img) {
          backupThumbnail = {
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

      project.snapshots.restore(snapshot.id, {
        backup: option?.backup,
        backupThumbnail,
      });
      requestCanvasRender('snapshot loaded');
    },
    { deferDialog: true }
  );
}

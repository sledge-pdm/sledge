import type { HistoryRevisionV3 } from '@sledge-pdm/core';
import { normalizeMaxLayerCount } from '~/config/GlobalConfig';
import { projectSession } from '~/engine';
import { PaletteType } from '~/features/color/palette';
import { setPaletteColor } from '~/features/color/service';
import { markProjectChanged } from '~/features/project';
import { globalConfig } from '~/stores/GlobalStores';

export type HistoryStateSnapshot = {
  canUndo: boolean;
  canRedo: boolean;
  lastLabel?: string;
};

type HistoryListener = (state: HistoryStateSnapshot) => void;

/**
 * Thin facade over `projectSession`'s Git-style immutable timeline.
 * Preserves the reactive subscription API consumed by History panel & CanvasControls.
 */
export class HistoryManager {
  private readonly listeners = new Set<HistoryListener>();

  constructor() {
    projectSession.setMaxHistoryGetter(() => globalConfig.editor.maxHistoryItemsCount);
    projectSession.setMaxLayerCountGetter(() => normalizeMaxLayerCount(Number(globalConfig.editor.maxLayerCount)));
    projectSession.setPaletteApplier((updates) => {
      for (const u of updates) {
        setPaletteColor(u.palette as PaletteType, u.color);
      }
    });
    projectSession.subscribe((ev) => {
      if (ev.markDirty) {
        markProjectChanged();
      }
      if (ev.historyChanged || ev.kind === 'load' || ev.kind === 'historyClear') {
        this.emitChange();
      }
    });
  }

  getTimeline(): readonly HistoryRevisionV3[] {
    return projectSession.getTimeline();
  }

  getCursor(): number {
    return projectSession.getCursor();
  }

  getUndoStack(): HistoryRevisionV3[] {
    return projectSession.getUndoRevisions();
  }

  getRedoStack(): HistoryRevisionV3[] {
    return projectSession.getRedoRevisions();
  }

  undo(): void {
    projectSession.undo();
  }

  redo(): void {
    projectSession.redo();
  }

  jumpToRevision(index: number): boolean {
    return projectSession.jumpToRevision(index);
  }

  canUndo(): boolean {
    return projectSession.canUndo();
  }

  canRedo(): boolean {
    return projectSession.canRedo();
  }

  onChange(listener: HistoryListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  clearHistory(): void {
    projectSession.clearHistory();
  }

  private snapshot(): HistoryStateSnapshot {
    const rev = projectSession.getCurrentRevision();
    return {
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      lastLabel: rev?.label,
    };
  }

  private emitChange(): void {
    const snap = this.snapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}

export const historyManager = new HistoryManager();

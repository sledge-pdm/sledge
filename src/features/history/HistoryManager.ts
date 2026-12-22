import type { HistoryRevision } from '@sledge-pdm/engine';
import { normalizeMaxLayerCount } from '~/config/GlobalConfig';
import { project } from '~/engine';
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

export class HistoryManager {
  private readonly listeners = new Set<HistoryListener>();

  constructor() {
    project.history.setMaxHistoryGetter(() => globalConfig.editor.maxHistoryItemsCount);
    project.layers.setMaxLayerCountGetter(() => normalizeMaxLayerCount(Number(globalConfig.editor.maxLayerCount)));
    project.history.setPaletteApplier((updates) => {
      for (const u of updates) {
        setPaletteColor(u.palette as PaletteType, u.color);
      }
    });
    project.subscribe((ev) => {
      if (ev.markDirty) {
        markProjectChanged();
      }
      if (ev.historyChanged || ev.kind === 'load' || ev.kind === 'historyClear') {
        this.emitChange();
      }
    });
  }

  getTimeline(): readonly HistoryRevision[] {
    return project.history.timeline;
  }

  getCursor(): number {
    return project.history.cursor;
  }

  getUndoStack(): HistoryRevision[] {
    return project.history.getUndoRevisions();
  }

  getRedoStack(): HistoryRevision[] {
    return project.history.getRedoRevisions();
  }

  undo(): void {
    project.history.undo();
  }

  redo(): void {
    project.history.redo();
  }

  jumpToRevision(index: number): boolean {
    return project.history.jumpTo(index);
  }

  canUndo(): boolean {
    return project.history.canUndo;
  }

  canRedo(): boolean {
    return project.history.canRedo;
  }

  onChange(listener: HistoryListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  clearHistory(): void {
    project.history.clear();
  }

  private snapshot(): HistoryStateSnapshot {
    const rev = project.history.current;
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

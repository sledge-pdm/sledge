export type { HistoryRevisionV3 as HistoryEntry } from '@sledge-pdm/core';
export { HistoryManager, historyManager, type HistoryStateSnapshot } from './HistoryManager';
export { tryJumpToRevision, tryRedo, tryUndo } from './service';

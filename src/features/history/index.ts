export type { HistoryRevision as HistoryEntry } from '@sledge-pdm/engine';
export { HistoryManager, historyManager, type HistoryStateSnapshot } from './HistoryManager';
export { tryJumpToRevision, tryRedo, tryUndo } from './service';

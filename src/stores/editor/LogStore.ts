export type LogKind = 'persistent' | 'info' | 'success' | 'warn' | 'error';

export type LogStore = {
  bottomBarText: string;
  bottomBarKind: LogKind;
};

export const defaultLogStore: LogStore = {
  bottomBarText: 'rotate: shift+wheel / drag: ctrl+drag',
  bottomBarKind: 'persistent',
};

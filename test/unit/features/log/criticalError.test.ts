import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearCriticalErrors,
  clearDynamicImportErrors,
  criticalErrorNotices,
  dismissCriticalError,
  pushCriticalError,
} from '~/features/log/criticalError';

describe('features/log/criticalError', () => {
  beforeEach(() => {
    clearCriticalErrors();
  });

  it('deduplicates repeated Vite HMR dynamic import errors with varying ?t= timestamps', () => {
    pushCriticalError(new TypeError('Failed to fetch dynamically imported module: http://localhost:5173/src/config/SectionTabs.tsx?t=1000'));
    pushCriticalError(new TypeError('Failed to fetch dynamically imported module: http://localhost:5173/src/config/SectionTabs.tsx?t=2000'));

    const list = criticalErrorNotices();
    expect(list).toHaveLength(1);
    expect(list[0].count).toBe(2);
    expect(list[0].isDynamicImportError).toBe(true);
    expect(list[0].message).toContain('t=2000');
  });

  it('clears only dynamic import errors while keeping regular runtime errors', () => {
    pushCriticalError(new Error('Regular failure'));
    pushCriticalError(new TypeError('Failed to fetch dynamically imported module: http://localhost:5173/foo.tsx?t=1'));

    expect(criticalErrorNotices()).toHaveLength(2);
    clearDynamicImportErrors();

    const remaining = criticalErrorNotices();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].message).toBe('Regular failure');
  });

  it('caps active notices at 3 and supports dismissing by id', () => {
    pushCriticalError(new Error('e1'));
    pushCriticalError(new Error('e2'));
    pushCriticalError(new Error('e3'));
    pushCriticalError(new Error('e4'));

    const list = criticalErrorNotices();
    expect(list).toHaveLength(3);
    expect(list.map((n) => n.message)).toEqual(['e4', 'e3', 'e2']);

    dismissCriticalError(list[0].id);
    expect(criticalErrorNotices().map((n) => n.message)).toEqual(['e3', 'e2']);
  });
});

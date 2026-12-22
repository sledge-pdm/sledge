import { finalizeActiveStroke, hasActiveStroke, project } from '~/engine';
import { isBusy } from '~/features/busy';
import { logUserInfo, logUserWarn } from '~/features/log';
import { perfCollector } from '~/features/perf';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';

export function tryUndo() {
  if (!settleBeforeSteppingHistory()) return;
  if (project.history.canUndo) {
    perfCollector.measureOpSync({ kind: 'history.undo', category: 'history', mode: 'oneshot', params: { steps: 1 } }, (op) => {
      const t0 = op ? performance.now() : 0;
      project.history.undo();
      if (op) op.addPhase('apply', performance.now() - t0);
    });
  } else {
    logUserWarn('Nothing to undo.');
  }
}

export function tryRedo() {
  if (!settleBeforeSteppingHistory()) return;
  if (project.history.canRedo) {
    perfCollector.measureOpSync({ kind: 'history.redo', category: 'history', mode: 'oneshot', params: { steps: 1 } }, (op) => {
      const t0 = op ? performance.now() : 0;
      project.history.redo();
      if (op) op.addPhase('apply', performance.now() - t0);
    });
  } else {
    logUserWarn('Nothing to redo.');
  }
}

export function tryJumpToRevision(targetIndex: number) {
  if (!settleBeforeSteppingHistory()) return;
  const steps = Math.abs(targetIndex - project.history.cursor);
  perfCollector.measureOpSync({ kind: 'history.jump', category: 'history', mode: 'oneshot', params: { steps, targetIndex } }, (op) => {
    const t0 = op ? performance.now() : 0;
    project.history.jumpTo(targetIndex);
    if (op) op.addPhase('apply', performance.now() - t0);
  });
}

function settleBeforeSteppingHistory(): boolean {
  if (isBusy()) {
    logUserWarn('cannot undo or redo while an operation is running.');
    return false;
  }
  if (hasActiveStroke()) {
    finalizeActiveStroke();
    logUserInfo('stroke interrupted. press again to step history.');
    return false;
  }
  if (floatingMoveManager.isMoving()) {
    floatingMoveManager.cancel();
    logUserInfo('move interrupted. press again to step history.');
    return false;
  }
  return true;
}

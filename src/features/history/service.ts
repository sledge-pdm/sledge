import { finalizeActiveStroke, hasActiveStroke } from '~/engine';
import { isBusy } from '~/features/busy';
import { logUserInfo, logUserWarn } from '~/features/log';
import { perfCollector } from '~/features/perf';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { requestCanvasRender } from '~/webgl/service';
import { historyManager } from './HistoryManager';

export function tryUndo() {
  if (!settleBeforeSteppingHistory()) return;
  if (historyManager.canUndo()) {
    perfCollector.measureOpSync({ kind: 'history.undo', category: 'history', mode: 'oneshot', params: { steps: 1 } }, (op) => {
      const t0 = op ? performance.now() : 0;
      historyManager.undo();
      if (op) op.addPhase('apply', performance.now() - t0);
      requestCanvasRender('undo');
    });
  } else {
    logUserWarn('Nothing to undo.');
  }
}

export function tryRedo() {
  if (!settleBeforeSteppingHistory()) return;
  if (historyManager.canRedo()) {
    perfCollector.measureOpSync({ kind: 'history.redo', category: 'history', mode: 'oneshot', params: { steps: 1 } }, (op) => {
      const t0 = op ? performance.now() : 0;
      historyManager.redo();
      if (op) op.addPhase('apply', performance.now() - t0);
      requestCanvasRender('redo');
    });
  } else {
    logUserWarn('Nothing to redo.');
  }
}

export function tryJumpToRevision(targetIndex: number) {
  if (!settleBeforeSteppingHistory()) return;
  const steps = Math.abs(targetIndex - historyManager.getCursor());
  perfCollector.measureOpSync({ kind: 'history.jump', category: 'history', mode: 'oneshot', params: { steps, targetIndex } }, (op) => {
    const t0 = op ? performance.now() : 0;
    const jumped = historyManager.jumpToRevision(targetIndex);
    if (op) op.addPhase('apply', performance.now() - t0);
    if (jumped) {
      requestCanvasRender(`jumpRevision:${targetIndex}`);
    }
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

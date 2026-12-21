import { finalizeActiveStroke, hasActiveStroke } from '~/engine';
import { isBusy } from '~/features/busy';
import { logUserInfo, logUserWarn } from '~/features/log';
import { floatingMoveManager } from '~/features/selection/FloatingMoveManager';
import { requestCanvasRender } from '~/webgl/service';
import { historyManager } from './HistoryManager';

export function tryUndo() {
  if (!settleBeforeSteppingHistory()) return;
  if (historyManager.canUndo()) {
    historyManager.undo();
    requestCanvasRender('undo');
  } else {
    logUserWarn('Nothing to undo.');
  }
}

export function tryRedo() {
  if (!settleBeforeSteppingHistory()) return;
  if (historyManager.canRedo()) {
    historyManager.redo();
    requestCanvasRender('redo');
  } else {
    logUserWarn('Nothing to redo.');
  }
}

export function tryJumpToRevision(targetIndex: number) {
  if (!settleBeforeSteppingHistory()) return;
  if (historyManager.jumpToRevision(targetIndex)) {
    requestCanvasRender(`jumpRevision:${targetIndex}`);
  }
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

import { isBusy } from '~/features/busy';
import { exclusiveEditSessionLabels, interruptEditSessions } from '~/features/edit_session';
import { logUserInfo, logUserWarn } from '~/features/log';
import { updateFrascoCanvas } from '~/webgl/service';
import { historyManager } from './HistoryManager';

/**
 * @description settle whatever stands in the way of stepping history, and say whether the step itself may
 *   go ahead. not a plain predicate: an open edit is ended here, so the press that asked is answered by
 *   that and returns false.
 */
function settleBeforeSteppingHistory(): boolean {
  if (isBusy()) {
    logUserWarn('cannot undo or redo while an operation is running.');
    return false;
  }
  const labels = exclusiveEditSessionLabels();
  if (interruptEditSessions()) {
    logUserInfo(`${labels.join(', ')} interrupted. press again to step history.`);
    return false;
  }
  return true;
}

export function tryUndo() {
  if (!settleBeforeSteppingHistory()) return;
  if (historyManager.canUndo()) {
    historyManager.undo();
    updateFrascoCanvas('undo');
  } else {
    logUserWarn('Nothing to undo.');
  }
}

export function tryRedo() {
  if (!settleBeforeSteppingHistory()) return;
  if (historyManager.canRedo()) {
    historyManager.redo();
    updateFrascoCanvas('redo');
  } else {
    logUserWarn('Nothing to redo.');
  }
}

export function tryJumpToRevision(targetIndex: number) {
  if (!settleBeforeSteppingHistory()) return;
  if (historyManager.jumpToRevision(targetIndex)) {
    updateFrascoCanvas(`jumpRevision:${targetIndex}`);
  }
}

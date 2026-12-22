import { css } from '@acab/ecsstatic';
import { Nothing } from '@sledge-pdm/ui';
import { Component, createMemo, For, Show } from 'solid-js';
import HistoryItemRow from '~/components/section/history/ProjectHistoryItem';
import SectionItem from '~/components/section/SectionItem';
import { sectionContent, sectionSubCaption, sectionSubContent } from '~/components/section/SectionStyles';
import { historyRev, project } from '~/engine';
import { tryJumpToRevision } from '~/features/history';

const historyContentStyle = css`
  margin-top: 8px;
  gap: 8px;
`;

const redoContentStyle = css`
  flex-direction: column;
  padding: 0;
`;

const undoContentStyle = css`
  flex-direction: column-reverse;
  padding: 0;
`;

const History: Component = () => {
  const historyState = createMemo(() => {
    historyRev();
    return {
      initialEntry: project.history.timeline[0],
      undoStack: project.history.getUndoRevisions(),
      redoStack: project.history.getRedoRevisions(),
      cursor: project.history.cursor,
    };
  });

  return (
    <SectionItem title={`history`}>
      <div class={`${sectionContent} ${historyContentStyle}`}>
        <p class={sectionSubCaption}>redo stack ({historyState().redoStack.length})</p>
        <div class={`${sectionSubContent} ${redoContentStyle}`}>
          <Show when={historyState().redoStack.length > 0} fallback={<Nothing>no redo stack.</Nothing>}>
            <For each={historyState().redoStack}>
              {(action, i) => {
                const index = () => historyState().redoStack.length - i();
                const targetRevision = () => historyState().cursor + historyState().redoStack.length - i();
                return <HistoryItemRow action={action} index={index} isFuture={true} onClick={() => tryJumpToRevision(targetRevision())} />;
              }}
            </For>
          </Show>
        </div>

        <p class={sectionSubCaption}>{`undo stack (${historyState().undoStack.length})`}</p>
        <div class={`${sectionSubContent} ${undoContentStyle}`}>
          <Show when={historyState().undoStack.length > 0 || historyState().redoStack.length > 0} fallback={<Nothing>no undo stack.</Nothing>}>
            <Show when={historyState().initialEntry}>
              {(init) => <HistoryItemRow action={init()} index={0} isCurrent={historyState().cursor === 0} onClick={() => tryJumpToRevision(0)} />}
            </Show>
            <For each={historyState().undoStack}>
              {(action, i) => {
                const index = () => i() + 1;
                const isCurrent = () => i() + 1 === historyState().cursor;
                return <HistoryItemRow action={action} index={index} isCurrent={isCurrent()} onClick={() => tryJumpToRevision(i() + 1)} />;
              }}
            </For>
          </Show>
        </div>
      </div>
    </SectionItem>
  );
};

export default History;

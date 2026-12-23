import { css } from '@acab/ecsstatic';
import { clsx } from '@sledge-pdm/ui';
import { Component, createMemo, For, Show } from 'solid-js';
import HistoryItemRow from '~/components/section/history/ProjectHistoryItem';
import SectionItem from '~/components/section/SectionItem';
import { sectionContent } from '~/components/section/SectionStyles';
import { historyRev, project } from '~/engine';
import { tryJumpToRevision } from '~/features/history';

const historyContentStyle = css`
  gap: 0px;
  padding: 4px 0;
`;

const redoContentStyle = css`
  display: flex;
  flex-direction: column;
  padding: 0;
`;

const divider = css`
  height: 1px;
  margin-top: -1px;
  width: 100%;
  background: var(--color-active);
`;

const undoContentStyle = css`
  display: flex;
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
    <SectionItem id='history.main' title='history.' sizing='fill' scrollable>
      <div class={clsx(sectionContent, historyContentStyle)}>
        <div class={redoContentStyle}>
          <Show when={historyState().redoStack.length > 0}>
            <For each={historyState().redoStack}>
              {(action, i) => {
                const index = () => historyState().redoStack.length - i();
                const targetRevision = () => historyState().cursor + historyState().redoStack.length - i();
                return <HistoryItemRow action={action} index={index} isFuture={true} onClick={() => tryJumpToRevision(targetRevision())} />;
              }}
            </For>
          </Show>
        </div>

        <div class={divider} />

        <div class={undoContentStyle}>
          <Show when={historyState().undoStack.length > 0 || historyState().redoStack.length > 0}>
            <Show when={historyState().initialEntry}>
              {(init) => <HistoryItemRow action={init()} isCurrent={historyState().cursor === 0} onClick={() => tryJumpToRevision(0)} />}
            </Show>
            <For each={historyState().undoStack}>
              {(action, i) => {
                const index = () => i() - historyState().undoStack.length + 1;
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

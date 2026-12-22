import { css } from '@acab/ecsstatic';
import { Nothing } from '@sledge-pdm/ui';
import { Component, For, onCleanup, onMount, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import HistoryItemRow from '~/components/section/history/ProjectHistoryItem';
import SectionItem from '~/components/section/SectionItem';
import { sectionContent, sectionSubCaption, sectionSubContent } from '~/components/section/SectionStyles';
import { historyManager, tryJumpToRevision, type HistoryEntry } from '~/features/history';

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
  const [historyStore, setHistoryStore] = createStore<{
    initialEntry: HistoryEntry | undefined;
    undoStack: HistoryEntry[];
    redoStack: HistoryEntry[];
    cursor: number;
  }>({
    initialEntry: historyManager.getTimeline()[0],
    undoStack: historyManager.getUndoStack(),
    redoStack: historyManager.getRedoStack(),
    cursor: historyManager.getCursor(),
  });

  let dispose: (() => void) | undefined;
  onMount(() => {
    dispose = historyManager.onChange(() => {
      setHistoryStore({
        initialEntry: historyManager.getTimeline()[0],
        undoStack: [...historyManager.getUndoStack()],
        redoStack: [...historyManager.getRedoStack()],
        cursor: historyManager.getCursor(),
      });
    });
  });
  onCleanup(() => {
    dispose?.();
  });

  return (
    <SectionItem title={`history`}>
      <div class={`${sectionContent} ${historyContentStyle}`}>
        <p class={sectionSubCaption}>redo stack ({historyStore.redoStack.length})</p>
        <div class={`${sectionSubContent} ${redoContentStyle}`}>
          <Show when={historyStore.redoStack.length > 0} fallback={<Nothing>no redo stack.</Nothing>}>
            <For each={historyStore.redoStack}>
              {(action, i) => {
                const index = () => historyStore.redoStack.length - i();
                const targetRevision = () => historyStore.cursor + historyStore.redoStack.length - i();
                return (
                  <HistoryItemRow undo={false} action={action} index={index} isFuture={true} onClick={() => tryJumpToRevision(targetRevision())} />
                );
              }}
            </For>
          </Show>
        </div>

        <p class={sectionSubCaption}>{`undo stack (${historyStore.undoStack.length})`}</p>
        <div class={`${sectionSubContent} ${undoContentStyle}`}>
          <Show when={historyStore.undoStack.length > 0 || historyStore.redoStack.length > 0} fallback={<Nothing>no undo stack.</Nothing>}>
            <Show when={historyStore.initialEntry}>
              {(init) => (
                <HistoryItemRow undo={true} action={init()} index={0} isCurrent={historyStore.cursor === 0} onClick={() => tryJumpToRevision(0)} />
              )}
            </Show>
            <For each={historyStore.undoStack}>
              {(action, i) => {
                const index = () => i() + 1;
                const isCurrent = () => i() + 1 === historyStore.cursor;
                return (
                  <HistoryItemRow undo={true} action={action} index={index} isCurrent={isCurrent()} onClick={() => tryJumpToRevision(i() + 1)} />
                );
              }}
            </For>
          </Show>
        </div>
      </div>
    </SectionItem>
  );
};

export default History;

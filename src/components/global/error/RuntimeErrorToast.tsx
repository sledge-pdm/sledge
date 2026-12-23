import { css } from '@acab/ecsstatic';
import { Icon } from '@sledge-pdm/ui';
import { Component, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { clearCriticalErrors, criticalErrorNotices, dismissCriticalError, type CriticalErrorNotice } from '~/features/log/criticalError';
import { clipboard } from '~/utils/platform';

const hostRoot = css`
  position: absolute;
  right: 8px;
  bottom: 8px;
  z-index: var(--zindex-tooltip);
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  max-width: min(360px, calc(100% - 16px));
  pointer-events: none;
`;

const toastCard = css`
  display: flex;
  flex-direction: column;
  min-width: min(280px, 100%);
  max-width: 100%;
  box-sizing: border-box;
  background-color: var(--color-controls);
  border: 1px solid var(--color-error);
  box-shadow: 0 2px 6px var(--color-shadow-drop);
  pointer-events: auto;
`;

const toastHeader = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  background-color: var(--color-surface);
  border-bottom: 1px solid var(--color-border-secondary);
`;

const toastTitle = css`
  font-family: ZFB09;
  font-size: 8px;
  letter-spacing: 2px;
  color: var(--color-error);
  padding: 0px 8px;
  margin-top: 2px;
  margin-right: auto;
`;

const countBadge = css`
  font-family: ZFB03;
  font-size: 8px;
  color: var(--color-on-background-secondary);
`;

const closeButton = css`
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  padding: 5px;
  color: var(--color-on-background-secondary);
  cursor: pointer;

  &:hover {
    background: transparent;
    color: var(--color-on-background);
  }
`;

const toastBody = css`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
`;

const messageText = css`
  font-family: PM10;
  font-size: 10px;
  line-height: 1.35;
  letter-spacing: 0.5px;
  color: var(--color-on-background);
  overflow-wrap: anywhere;
  user-select: text;
  -webkit-user-select: text;
  max-height: 80px;
  overflow-y: auto;
`;

const stackPre = css`
  margin: 0;
  padding: 6px;
  background-color: var(--color-background);
  border: 1px solid var(--color-border-secondary);
  font-family: PM10;
  font-size: 10px;
  line-height: 1.3;
  color: var(--color-on-background-secondary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 120px;
  overflow-y: auto;
  user-select: text;
  -webkit-user-select: text;
`;

const actionsRow = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: flex-end;
  margin-top: 4px;
  gap: 6px;
`;

const hostFooter = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  pointer-events: auto;
`;

const ToastItem: Component<{ notice: CriticalErrorNotice }> = (props) => {
  const [showStack, setShowStack] = createSignal(false);
  const [copied, setCopied] = createSignal(false);
  let copiedTimer: number | undefined;

  onCleanup(() => {
    if (copiedTimer !== undefined) {
      window.clearTimeout(copiedTimer);
    }
  });

  const copyDetails = async () => {
    const text = props.notice.stack ? `${props.notice.message}\n\n${props.notice.stack}` : props.notice.message;
    try {
      await clipboard.writeText(text);
      setCopied(true);
      if (copiedTimer !== undefined) {
        window.clearTimeout(copiedTimer);
      }
      copiedTimer = window.setTimeout(() => {
        copiedTimer = undefined;
        setCopied(false);
      }, 1200);
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  };

  return (
    <div class={toastCard} role='status' aria-live='polite' data-runtime-error-toast>
      <div class={toastHeader}>
        <p class={toastTitle}>{props.notice.isDynamicImportError ? 'hmr / module error.' : 'runtime error.'}</p>
        <Show when={props.notice.count > 1}>
          <p class={countBadge}>x{props.notice.count}</p>
        </Show>
        <button type='button' class={closeButton} title='dismiss.' aria-label='dismiss' onClick={() => dismissCriticalError(props.notice.id)}>
          <Icon src='/assets/icons/misc/remove.png' base={8} />
        </button>
      </div>
      <div class={toastBody}>
        <p class={messageText}>{props.notice.message}</p>
        <Show when={showStack() && props.notice.stack}>
          <pre class={stackPre}>{props.notice.stack}</pre>
        </Show>
        <div class={actionsRow}>
          <Show when={props.notice.stack}>
            <button type='button' onClick={() => setShowStack((v) => !v)}>
              {showStack() ? 'hide stack.' : 'stack.'}
            </button>
          </Show>
          <button type='button' onClick={() => void copyDetails()}>
            {copied() ? 'copied.' : 'copy.'}
          </button>
        </div>
      </div>
    </div>
  );
};

const RuntimeErrorToast: Component = () => {
  const showReload = createMemo(() => import.meta.env.DEV || criticalErrorNotices().some((n) => n.isDynamicImportError));
  const showDismissAll = createMemo(() => criticalErrorNotices().length > 1);

  return (
    <Show when={criticalErrorNotices().length > 0}>
      <div class={hostRoot}>
        <For each={criticalErrorNotices()}>{(notice) => <ToastItem notice={notice} />}</For>
        <Show when={showReload() || showDismissAll()}>
          <div class={hostFooter}>
            <Show when={showDismissAll()}>
              <button type='button' onClick={() => clearCriticalErrors()}>
                dismiss all.
              </button>
            </Show>
            <Show when={showReload()}>
              <button type='button' onClick={() => window.location.reload()}>
                reload.
              </button>
            </Show>
          </div>
        </Show>
      </div>
    </Show>
  );
};

export default RuntimeErrorToast;

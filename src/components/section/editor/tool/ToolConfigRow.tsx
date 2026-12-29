import { css } from '@acab/ecsstatic';
import { Component, JSXElement, Show } from 'solid-js';

export const toolConfigForm = css`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const rowRoot = css`
  display: flex;
  flex-direction: column;
  width: 100%;
  gap: 4px;
`;

const rowLabelContainer = css`
  display: flex;
  flex-direction: row;
  min-width: 60px;
  gap: 8px;
  align-items: center;
  margin-top: 4px;
  margin-bottom: 2px;
`;

const rowLabelBorder = css`
  flex: 1;
  height: 1px;
  background-color: var(--color-border-secondary);
`;

const rowLabel = css`
  font-family: ZFB11;
  vertical-align: middle;
  margin-bottom: -1px;
  text-align: left;
  letter-spacing: 1px;
  color: var(--color-on-background-secondary);
`;

const rowContent = css`
  display: flex;
  flex-direction: row;
  flex-grow: 1;
  justify-content: end;
  margin-left: 4px;
`;

const ToolConfigRow: Component<{ label?: string; children?: JSXElement }> = (props) => {
  return (
    <div class={rowRoot}>
      <Show when={props.label}>
        <div class={rowLabelContainer}>
          <label class={rowLabel}>{props.label}</label>
          <div class={rowLabelBorder} />
        </div>
      </Show>
      <div class={rowContent}>{props.children}</div>
    </div>
  );
};

export default ToolConfigRow;

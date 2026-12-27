import { css } from '@acab/ecsstatic';
import { Component, JSXElement, Show } from 'solid-js';

const root = css`
  display: flex;
  flex-direction: column;
  width: 100%;
  gap: 4px;
`;

const labelContainer = css`
  display: flex;
  flex-direction: row;
  min-width: 60px;
  gap: 8px;
  align-items: center;
  margin-top: 4px;
  margin-bottom: 2px;
`;

const labelBorder = css`
  flex: 1;
  height: 1px;
  background-color: var(--color-border-secondary);
`;

const label = css`
  font-family: ZFB11;
  vertical-align: middle;
  margin-bottom: -1px;
  text-align: left;
  letter-spacing: 1px;
  color: var(--color-on-background-secondary);
`;

const content = css`
  display: flex;
  flex-direction: row;
  flex-grow: 1;
  justify-content: end;
  margin-left: 4px;
`;

interface Props {
  label?: string;
  children?: JSXElement;
}

const ToolConfigRow: Component<Props> = (props) => {
  return (
    <div class={root}>
      <Show when={props.label}>
        <div class={labelContainer}>
          <label class={label}>{props.label}</label>
          <div class={labelBorder} />
        </div>
      </Show>
      <div class={content}>{props.children}</div>
    </div>
  );
};

export default ToolConfigRow;

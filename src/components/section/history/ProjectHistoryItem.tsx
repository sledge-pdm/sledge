import { css } from '@acab/ecsstatic';
import { Icon } from '@sledge-pdm/ui';
import { Accessor, Component } from 'solid-js';
import { type HistoryEntry } from '~/features/history';

const historyRowStyle = css`
  display: flex;
  box-sizing: border-box;
  height: auto;
  gap: 8px;
  padding: 2px 4px;
  align-items: center;
  overflow: hidden;
  border-radius: 2px;
  cursor: pointer;
  &:hover {
    background-color: var(--color-button-hover, rgba(255, 255, 255, 0.08));
  }
`;

const currentRowStyle = css`
  background-color: var(--color-button-active, rgba(255, 255, 255, 0.14));
  color: var(--color-active);
`;

const futureRowStyle = css`
  opacity: 0.65;
`;

const indexStyle = css`
  width: 16px;
  opacity: 0.75;
`;

const descriptionStyle = css`
  white-space: pre-line;
  text-overflow: ellipsis;
  overflow: visible;
`;

const HistoryItemRow: Component<{
  undo?: boolean;
  action: HistoryEntry;
  index?: Accessor<number> | number;
  isCurrent?: boolean;
  isFuture?: boolean;
  onClick?: () => void;
}> = (props) => {
  const icon = () => props.action?.icon ?? '/assets/icons/actions/unknown.png';
  const description = () => props.action?.label || '<unknown>';

  return (
    <div
      class={`${historyRowStyle} ${props.isCurrent ? currentRowStyle : ''} ${props.isFuture ? futureRowStyle : ''}`}
      title={description()}
      onClick={() => props.onClick?.()}
    >
      <p class={indexStyle}>{typeof props.index === 'function' ? props.index() : props.index}</p>
      <div>
        <Icon src={icon()} color={props.isCurrent ? 'var(--color-active)' : 'var(--color-on-background)'} base={8} scale={1} />
      </div>
      <p class={descriptionStyle}>{description()}</p>
    </div>
  );
};

export default HistoryItemRow;

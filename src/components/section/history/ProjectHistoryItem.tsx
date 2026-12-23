import { css } from '@acab/ecsstatic';
import type { HistoryActionKind } from '@sledge-pdm/engine';
import { clsx, Icon } from '@sledge-pdm/ui';
import { Accessor, Component } from 'solid-js';
import { type HistoryEntry } from '~/features/history';

const historyRowStyle = css`
  display: flex;
  box-sizing: border-box;
  gap: 12px;
  padding: 8px 10px;
  align-items: center;
  overflow: hidden;
  border-radius: 2px;
  cursor: pointer;
  &:hover {
    background-color: var(--color-button-hover, rgba(255, 255, 255, 0.08));
  }
`;

const currentRowStyle = css`
  background-color: var(--color-surface, rgba(255, 255, 255, 0.14));
  color: var(--color-active);

  & > p {
    color: var(--color-active);
  }
`;

const futureRowStyle = css`
  opacity: 0.65;
`;

const indexStyle = css`
  font-family: ZFB03;
  width: 14px;
  text-align: end;
  opacity: 0.75;
`;

const descriptionStyle = css`
  font-family: ZFB09;
  white-space: pre-line;
  text-overflow: ellipsis;
  overflow: visible;
`;

const HistoryItemRow: Component<{
  action: HistoryEntry;
  index?: Accessor<number> | number;
  isCurrent?: boolean;
  isFuture?: boolean;
  onClick?: () => void;
}> = (props) => {
  const icon = () => resolveHistoryIcon(props.action?.actionKind);
  const description = () => props.action?.label || '<unknown>';

  return (
    <div
      class={clsx(historyRowStyle, props.isCurrent && currentRowStyle, props.isFuture && futureRowStyle)}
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

const ACTION_KIND_ICONS: Readonly<Record<string, string>> = {
  stroke: '/assets/icons/tools/pen.png',
  eraser: '/assets/icons/tools/eraser.png',
  fill: '/assets/icons/tools/fill.png',
  selection: '/assets/icons/tools/rect_select.png',
  move: '/assets/icons/tools/move.png',
  layer: '/assets/icons/actions/layer.png',
  merge: '/assets/icons/context_menu/merge_down.png',
  clear: '/assets/icons/actions/clear.png',
  effect: '/assets/icons/actions/fx.png',
  image: '/assets/icons/actions/image.png',
  canvas: '/assets/icons/actions/canvas_size_bigger.png',
  color: '/assets/icons/actions/color_change.png',
  snapshot: '/assets/icons/actions/layer.png',
  init: '/assets/icons/actions/unknown.png',
};

function resolveHistoryIcon(actionKind?: HistoryActionKind): string {
  if (!actionKind) return '/assets/icons/actions/unknown.png';
  return ACTION_KIND_ICONS[actionKind] ?? '/assets/icons/actions/unknown.png';
}

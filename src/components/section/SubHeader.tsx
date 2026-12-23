import { css } from '@acab/ecsstatic';
import { clsx, color, Icon } from '@sledge-pdm/ui';
import { Component, For, JSX, Show } from 'solid-js';
import { sectionCaption } from '~/components/section/SectionStyles';

const container = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  flex: 0 0 auto;
  background-color: var(--color-surface);
  border-bottom: 1px solid var(--color-border-secondary);
  padding: 0 8px;
  gap: 6px;
  width: 100%;
  height: 16px;
  box-sizing: border-box;
  cursor: default;
`;

const expandableContainer = css`
  cursor: pointer;

  &:hover {
    background-color: var(--color-button-hover);
  }

  &:hover > p {
    color: var(--color-on-background);
  }
`;

const triangleWrapper = css`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 8px;
  height: 8px;
  flex-shrink: 0;
`;

const iconsContainer = css`
  display: flex;
  flex-direction: row;
  margin-left: 8px;
  gap: 6px;
`;

const iconWrapper = css`
  display: flex;
  flex-direction: row;
  height: 14px;
  width: 14px;
  align-items: center;
  justify-content: center;
`;

export interface SubHeaderIcon {
  src: string;
  onClick: (e: MouseEvent) => void;
  disabled?: boolean;
}

interface Props {
  icons?: SubHeaderIcon[];
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  children: JSX.Element;
}

export const SectionSubHeader: Component<Props> = (props) => {
  const expanded = () => props.expanded ?? true;

  return (
    <div
      class={clsx(container, props.expandable && expandableContainer)}
      onClick={() => {
        if (props.expandable) {
          props.onToggle?.();
        }
      }}
    >
      <Show when={props.expandable}>
        <div class={triangleWrapper}>
          <Icon
            src={'/assets/icons/misc/triangle_5.png'}
            base={5}
            color={color.onBackgroundSecondary}
            transform={expanded() ? undefined : 'rotate(-90deg)'}
          />
        </div>
      </Show>

      <p class={sectionCaption}>{props.children}</p>

      <Show when={expanded() && props.icons}>
        <div class={iconsContainer}>
          <For each={props.icons}>
            {(item) => {
              const disabled = item.disabled ?? false;
              return (
                <div
                  class={iconWrapper}
                  style={{ cursor: disabled ? 'default' : 'pointer', 'pointer-events': disabled ? 'none' : 'all' }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                    if (!disabled) item.onClick(e);
                  }}
                >
                  <Icon src={item.src} base={8} color={disabled ? color.muted : color.onBackground} hoverColor={color.active} />
                </div>
              );
            }}
          </For>
        </div>
      </Show>
    </div>
  );
};

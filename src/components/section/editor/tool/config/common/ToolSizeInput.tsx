import { css } from '@acab/ecsstatic';
import { Component, createEffect, createSignal, Show } from 'solid-js';
import { Consts } from '~/Consts';

const root = css`
  min-width: 60px;
  width: 60px;
  white-space: nowrap;
`;
const sizeLabelContainer = css`
  min-width: 0;
  padding: 0;
  gap: 2px;
  display: flex;
  align-items: end;
`;
const sizeValue = css`
  font-family: ZFB03B;
  font-size: 16px;
  padding: 0;
  letter-spacing: 1px;
`;
const sizeUnit = css`
  font-family: ZFB08;
  font-size: 8px;
  padding: 0;
  /*color: var(--color-on-background-secondary);*/
`;
const sizeInput = css`
  width: 100%;
  font-family: ZFB09;
  font-size: 16px;
  min-width: 0;
  padding: 0;
  letter-spacing: 1px;
`;

const ToolSizeInput: Component<{ value: number | undefined; onChange: (value: number) => void }> = (props) => {
  const [editing, setEditing] = createSignal(false);
  let inputRef: HTMLInputElement | undefined;

  createEffect(() => {
    if (editing()) {
      inputRef?.focus();
      inputRef?.select();
    }
  });

  const apply = () => {
    if (!editing()) return;
    const value = inputRef?.valueAsNumber;
    setEditing(false);
    if (value !== undefined && Number.isFinite(value)) {
      props.onChange(Math.max(1, Math.min(Consts.maxPenSize, Math.round(value))));
    }
  };

  return (
    <div class={root}>
      <Show
        when={editing()}
        fallback={
          <div
            class={sizeLabelContainer}
            role='button'
            tabIndex={0}
            aria-label='Edit size'
            onDblClick={() => setEditing(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setEditing(true);
              }
            }}
          >
            <p class={sizeValue}>{props.value}</p>
            <p class={sizeUnit}>px</p>
          </div>
        }
      >
        <input
          ref={inputRef}
          class={sizeInput}
          type='number'
          aria-label='Size'
          value={props.value}
          min={1}
          max={Consts.maxPenSize}
          step={1}
          onBlur={apply}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              apply();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditing(false);
            }
          }}
        />
      </Show>
    </div>
  );
};

export default ToolSizeInput;

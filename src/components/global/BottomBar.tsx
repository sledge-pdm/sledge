import { css } from '@acab/ecsstatic';
import { color, Slider } from '@sledge-pdm/ui';
import { Component, createEffect, onMount } from 'solid-js';
import ThemeToggle from '~/components/global/ThemeToggle';
import { rotateInAreaCenter } from '~/features/canvas';
import { resetBottomBarText } from '~/features/log/bottomBar';
import { LogKind } from '~/stores/editor/LogStore';
import { interactStore, logStore, toolStore } from '~/stores/EditorStores';

const bottomInfoRoot = css`
  display: flex;
  flex-direction: row;
  box-sizing: content-box;
  flex-wrap: wrap;
  background-color: var(--color-controls);
  border-top: 1px solid var(--color-border);
  /* box-shadow:
    inset 0 1px 0 var(--color-shadow-top-light),
    inset 0 -1px 0 var(--color-shadow-bottom-shadow); */
  height: 16px;
  padding-left: 16px; /* same as titlebar shift */
  z-index: var(--zindex-bottom-info);
  pointer-events: all;
  overflow-y: visible;
`;

const bottomInfoContainer = css`
  display: flex;
  flex-direction: row;
  height: 100%;
  width: 100%;
  align-items: center;
  gap: var(--spacing-md);
`;

const bottomInfoText = css`
  font-family: k12x8;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

const bottomInfoContainerRight = css`
  display: flex;
  flex-direction: row;
  flex-grow: 1;
  align-items: center;
  justify-content: end;
  gap: var(--spacing-md);
  overflow: visible;
`;

const sliderContainer = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  width: 160px;
  overflow: visible;
`;

const rotationLabel = css`
  width: 72px;
`;

const TEXT_COLOR_BY_KIND: Readonly<Record<LogKind, string>> = {
  persistent: color.muted,
  info: color.onBackground,
  success: color.enabled,
  warn: color.warn,
  error: color.error,
};

const BottomBar: Component = () => {
  onMount(() => {
    resetBottomBarText();
  });

  createEffect(() => {
    toolStore.activeToolCategory;
    resetBottomBarText();
  });

  const textColor = () => TEXT_COLOR_BY_KIND[logStore?.bottomBarKind] ?? TEXT_COLOR_BY_KIND.persistent;

  return (
    <div id='bottom-info' class={bottomInfoRoot}>
      <div class={bottomInfoContainer}>
        {/** <p style={{ width: '56px' }}>x{interactStore.zoomByReference}</p> */}
        <p class={bottomInfoText} style={{ color: textColor() }}>
          {logStore.bottomBarText}
        </p>
        <div class={bottomInfoContainerRight}>
          <div class={sliderContainer}>
            <p class={rotationLabel}>{interactStore.rotation.toFixed(1)}°</p>
            <Slider
              labelMode='none'
              appearance='simple'
              value={interactStore.rotation}
              min={-180}
              max={180}
              floatSignificantDigits={1}
              wheelSpin={true}
              allowFloat={true}
              onChange={(v) => rotateInAreaCenter(v)}
              dblClickResetValue={0}
              onPointerDownOnValidArea={(e) => {
                if (e.ctrlKey || e.metaKey) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.stopImmediatePropagation();
                  rotateInAreaCenter(0);
                  return false;
                }
                return true;
              }}
            />
          </div>
          <ThemeToggle noBackground={true} />
        </div>
      </div>
    </div>
  );
};

export default BottomBar;

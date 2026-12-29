import { css } from '@acab/ecsstatic';
import { color, Dropdown, Icon, Slider } from '@sledge-pdm/ui';
import { Component, createMemo } from 'solid-js';
import ToolConfigRow, { toolConfigForm } from '~/components/section/editor/tool/ToolConfigRow';
import ToolSizeInput from '~/components/section/editor/tool/ToolSizeInput';
import { Consts } from '~/Consts';
import { EraserPresetConfig, PenPresetConfig } from '~/features/tools/ToolTypes';

const brushSizeContainer = css`
  display: flex;
  align-items: center;
  width: 100%;
  gap: 8px;
`;

const brushSizeControls = css`
  display: flex;
  align-items: center;
  width: 100%;
  flex: 1;
  gap: 10px;
`;

const brushSizeIcon = css`
  min-width: 8px;
  min-height: 8px;
`;

type BrushConfig = PenPresetConfig | EraserPresetConfig;

interface Props {
  categoryId: 'pen' | 'eraser';
  config: BrushConfig;
  onChange: <K extends keyof BrushConfig & string>(key: K, value: BrushConfig[K]) => void;
}

const BrushToolConfig: Component<Props> = (props) => {
  const addSizeSafe = (amount: number) => {
    if (props.config.size === undefined) return;
    const nextSize = props.config.size + amount;
    if (nextSize >= 1 && nextSize <= Consts.maxPenSize) {
      props.onChange('size', nextSize);
    }
  };

  const isMinSize = createMemo(() => props.config.size === 1);
  const isMaxSize = createMemo(() => props.config.size === Consts.maxPenSize);

  return (
    <div class={toolConfigForm}>
      <ToolConfigRow>
        <div class={brushSizeContainer}>
          <ToolSizeInput value={props.config.size} onChange={(v) => props.onChange('size', v)} />
          <div class={brushSizeControls}>
            <Icon
              class={brushSizeIcon}
              src='/assets/icons/misc/minus.png'
              base={8}
              pointerCursor={!isMinSize()}
              color={isMinSize() ? color.muted : color.onBackground}
              hoverColor={isMinSize() ? color.muted : color.active}
              onClick={() => addSizeSafe(-1)}
            />
            <Slider
              labelMode='none'
              value={props.config.size}
              min={1}
              max={Consts.maxPenSize}
              allowFloat={false}
              wheelSpin
              onChange={(v) => props.onChange('size', v)}
            />
            <Icon
              class={brushSizeIcon}
              src='/assets/icons/misc/add.png'
              base={8}
              pointerCursor={!isMaxSize()}
              color={isMaxSize() ? color.muted : color.onBackground}
              hoverColor={isMaxSize() ? color.muted : color.active}
              onClick={() => addSizeSafe(1)}
            />
          </div>
        </div>
      </ToolConfigRow>
      {/*<ToolConfigRow>
        <SizeHistoryRow categoryId={props.categoryId} />
      </ToolConfigRow>*/}
      <ToolConfigRow>
        <Slider
          labelMode='left'
          labelWidth={60}
          value={props.config.opacity}
          min={1}
          max={100}
          allowFloat={false}
          allowDirectInput
          wheelSpin
          customFormat={(v) => `${v} %`}
          onChange={(v) => props.onChange('opacity', v)}
        />
      </ToolConfigRow>
      <ToolConfigRow label='Shape'>
        <Dropdown
          value={props.config.shape!}
          options={[
            { value: 'square', label: 'Square' },
            { value: 'circle', label: 'Circle' },
          ]}
          onChange={(v) => props.onChange('shape', v)}
        />
      </ToolConfigRow>
    </div>
  );
};

export default BrushToolConfig;

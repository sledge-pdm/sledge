import { css } from '@acab/ecsstatic';
import { clsx } from '@sledge-pdm/ui';
import { Component, createSignal, JSX } from 'solid-js';
import { SectionSubHeader, SubHeaderIcon } from '~/components/section/SubHeader';
import { isSubsectionExpanded, setSubsectionExpanded } from '~/features/config/TabContentController';
import { type SubsectionId } from '~/stores/editor/SidebarLayout';
import { sectionRoot, sectionScrollArea } from './SectionStyles';

export type SectionSizing = 'fixed' | 'fill';

const sectionRootFixed = css`
  flex: 0 0 auto;
`;

const sectionRootFill = css`
  flex: 1 1 0;
  min-height: 140px;
  overflow: hidden;

  &:last-child {
    border-bottom: none;
  }
`;

const sectionRootCollapsed = css`
  flex: 0 0 auto;
  min-height: 0;
  border-bottom: none;
`;

const sectionBodyFixed = css`
  display: flex;
  flex-direction: column;
  width: 100%;
`;

const sectionBodyFill = css`
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  width: 100%;
  overflow: hidden;
`;

const sectionBodyHidden = css`
  display: none;
`;

interface Props {
  id?: SubsectionId;
  title?: string;
  sizing?: SectionSizing;
  scrollable?: boolean;
  minHeight?: number;
  expandable?: boolean;
  defaultExpanded?: boolean;
  subHeaderIcons?: SubHeaderIcon[];
  children: JSX.Element;
}

const SectionItem: Component<Props> = (props) => {
  const [localExpanded, setLocalExpanded] = createSignal(props.defaultExpanded ?? true);

  const expanded = () => (props.id ? isSubsectionExpanded(props.id, props.defaultExpanded ?? true) : localExpanded());

  const toggleExpanded = () => {
    const next = !expanded();
    if (props.id) {
      setSubsectionExpanded(props.id, next);
    } else {
      setLocalExpanded(next);
    }
  };

  const isFill = () => props.sizing === 'fill';
  const isScrollable = () => props.scrollable ?? isFill();

  return (
    <div
      class={clsx(sectionRoot, !expanded() ? sectionRootCollapsed : isFill() ? sectionRootFill : sectionRootFixed)}
      style={expanded() && isFill() && props.minHeight !== undefined ? { 'min-height': `${props.minHeight}px` } : undefined}
      data-subsection-id={props.id}
      data-expanded={expanded() ? 'true' : 'false'}
    >
      <SectionSubHeader expandable={props.expandable} expanded={expanded()} onToggle={toggleExpanded} icons={props.subHeaderIcons}>
        {props.title}
      </SectionSubHeader>
      <div class={clsx(!expanded() ? sectionBodyHidden : isScrollable() ? sectionScrollArea : isFill() ? sectionBodyFill : sectionBodyFixed)}>
        {props.children}
      </div>
    </div>
  );
};
export default SectionItem;

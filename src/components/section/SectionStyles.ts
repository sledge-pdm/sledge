import { css } from '@acab/ecsstatic';

export const sectionRoot = css`
  display: flex;
  flex-direction: column;
  width: 100%;
  box-sizing: border-box;
  border-bottom: 1px solid var(--color-border-secondary);
`;

export const sectionContent = css`
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  width: 100%;
  padding: 10px 10px 10px 10px;
  box-sizing: border-box;
`;

export const sectionPinnedArea = css`
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
  width: 100%;
  padding: 8px 10px;
  box-sizing: border-box;
  border-bottom: 1px solid var(--color-border-secondary);
`;

export const sectionScrollArea = css`
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  width: 100%;
  box-sizing: border-box;
  overflow-y: auto;
  overflow-x: hidden;

  & > * {
    flex-shrink: 0;
  }

  &::-webkit-scrollbar {
    width: 4px;
    background-color: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background-color: var(--color-border-secondary);
  }

  &::-webkit-scrollbar-thumb:hover {
    background-color: var(--color-border);
  }
`;

export const sectionCaption = css`
  font-family: ZFB09;
  letter-spacing: 2px;
  font-size: 8px;
  color: var(--color-on-background-secondary);
  white-space: nowrap;
  margin-right: auto;
`;

export const sectionSubCaption = css`
  font-family: ZFB03;
  font-size: var(--text-sm);
  margin-top: 2px;
  margin-bottom: 4px;
  opacity: 0.8;
`;

export const sectionSubContent = css`
  display: flex;
  flex-direction: column;
  width: 100%;
  gap: 6px;
  padding-left: 6px;
`;

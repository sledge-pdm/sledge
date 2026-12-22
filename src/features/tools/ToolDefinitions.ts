import { FillTool } from '~/features/tools/behaviors/draw/fill/FillTool';
import { PenTool } from '~/features/tools/behaviors/draw/pen/PenTool';
import { MoveTool } from '~/features/tools/behaviors/move/MoveTool';
import { PipetteTool } from '~/features/tools/behaviors/pipette/PipetteTool';
import { AutoSelection } from '~/features/tools/behaviors/selection/auto/AutoSelection';
import { LassoSelection } from '~/features/tools/behaviors/selection/lasso/LassoSelection';
import { RectSelection } from '~/features/tools/behaviors/selection/rect/RectSelection';
import { TOOL_CATEGORIES, ToolCategory, ToolCategoryId } from '~/features/tools/ToolTypes';

let cachedToolCategories: Record<ToolCategoryId, ToolCategory> | null = null;

export function getToolCategories(): Record<ToolCategoryId, ToolCategory> {
  if (!cachedToolCategories) {
    cachedToolCategories = {
      [TOOL_CATEGORIES.PEN]: {
        id: TOOL_CATEGORIES.PEN,
        name: 'Pen',
        iconSrc: '/assets/icons/tools/pen.png',
        behavior: new PenTool(TOOL_CATEGORIES.PEN, false),
      },
      [TOOL_CATEGORIES.ERASER]: {
        id: TOOL_CATEGORIES.ERASER,
        name: 'Eraser',
        iconSrc: '/assets/icons/tools/eraser.png',
        behavior: new PenTool(TOOL_CATEGORIES.ERASER, true),
      },
      [TOOL_CATEGORIES.FILL]: {
        id: TOOL_CATEGORIES.FILL,
        name: 'Fill',
        iconSrc: '/assets/icons/tools/fill.png',
        behavior: new FillTool(),
      },
      [TOOL_CATEGORIES.PIPETTE]: {
        id: TOOL_CATEGORIES.PIPETTE,
        name: 'Pipette',
        iconSrc: '/assets/icons/tools/pipette.png',
        behavior: new PipetteTool(),
      },
      [TOOL_CATEGORIES.RECT_SELECTION]: {
        id: TOOL_CATEGORIES.RECT_SELECTION,
        name: 'Rect Select',
        iconSrc: '/assets/icons/tools/rect_select.png',
        behavior: new RectSelection(),
      },
      [TOOL_CATEGORIES.AUTO_SELECTION]: {
        id: TOOL_CATEGORIES.AUTO_SELECTION,
        name: 'Auto Select',
        iconSrc: '/assets/icons/tools/auto_select.png',
        behavior: new AutoSelection(),
      },
      [TOOL_CATEGORIES.LASSO_SELECTION]: {
        id: TOOL_CATEGORIES.LASSO_SELECTION,
        name: 'Lasso Select',
        iconSrc: '/assets/icons/tools/lasso_select.png',
        behavior: new LassoSelection(),
      },
      [TOOL_CATEGORIES.MOVE]: {
        id: TOOL_CATEGORIES.MOVE,
        name: 'Move',
        iconSrc: '/assets/icons/tools/move.png',
        behavior: new MoveTool(),
      },
    };
  }
  return cachedToolCategories;
}

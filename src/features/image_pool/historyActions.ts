import { HistoryContext, ImagePoolEntry, ProjectStateV3 } from '@sledge-pdm/core';
import { projectSession } from '~/engine';

const isSameEntryProps = (a: ImagePoolEntry, b: ImagePoolEntry): boolean => {
  if (a.id !== b.id) return false;
  if (a.opacity !== b.opacity) return false;
  if (a.visible !== b.visible) return false;
  if ((a.descriptionName ?? '') !== (b.descriptionName ?? '')) return false;
  if (a.base.width !== b.base.width || a.base.height !== b.base.height) return false;
  if (
    a.transform.x !== b.transform.x ||
    a.transform.y !== b.transform.y ||
    a.transform.scaleX !== b.transform.scaleX ||
    a.transform.scaleY !== b.transform.scaleY ||
    a.transform.rotation !== b.transform.rotation ||
    a.transform.flipX !== b.transform.flipX ||
    a.transform.flipY !== b.transform.flipY
  ) {
    return false;
  }
  return true;
};

/**
 * Commit an ImagePool entry edit that was previewed via silent updates (`register: false`).
 * Restores `baselineState` (or constructs before-state) as the previous revision and pushes current state.
 */
export function registerEntryUpdate(
  id: string,
  before: ImagePoolEntry,
  after: ImagePoolEntry,
  options?: { context?: HistoryContext; baselineState?: ProjectStateV3 }
) {
  if (isSameEntryProps(before, after)) return;

  const currentState = projectSession.getState();
  const baseline =
    options?.baselineState ??
    ({
      ...currentState,
      imagePool: currentState.imagePool.map((item) =>
        item.id === id
          ? {
              ...item,
              name: before.descriptionName,
              base: { ...before.base },
              transform: { ...before.transform },
              opacity: before.opacity,
              visible: before.visible,
            }
          : item
      ),
    } satisfies ProjectStateV3);

  projectSession.commitFromBaseline(baseline, {
    label: options?.context?.description ?? `update image / ${after.descriptionName ?? id}`,
    icon: options?.context?.icon ?? '/assets/icons/actions/image.png',
  });
}

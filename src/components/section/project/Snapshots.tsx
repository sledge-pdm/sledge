import { css } from '@acab/ecsstatic';
import { clsx, FoldBox, Nothing } from '@sledge-pdm/ui';
import { Component, createMemo, For, Show } from 'solid-js';
import SectionItem from '~/components/section/SectionItem';
import { project, snapshotsRev } from '~/engine';
import { deleteSnapshot, loadSnapshot, registerCurrentProjectSnapshot } from '~/features/snapshot';
import { enabledButton, errorButton } from '~/styles/styles';
import { useTimeAgoText } from '~/utils/TimeUtils';
import { sectionPinnedArea, sectionScrollArea } from '../SectionStyles';

const buttonsContainer = css`
  flex-direction: row;
  gap: 8px;
  justify-content: end;
  padding: 6px 10px;
`;
const snapshotsScrollArea = css`
  padding: 8px 10px 10px 10px;
`;
const snapshotsContainer = css`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const Snapshots: Component = () => {
  const sortedSnapshotIds = createMemo(() => {
    snapshotsRev();
    return [...project.snapshots.list].sort((a, b) => b.createdAt - a.createdAt).map((s) => s.id);
  });

  return (
    <SectionItem id='project.snapshots' title='snapshots.' sizing='fill' expandable defaultExpanded={false} scrollable={false} minHeight={140}>
      <div class={clsx(sectionPinnedArea, buttonsContainer)}>
        <button
          class={enabledButton}
          onClick={async () => {
            await registerCurrentProjectSnapshot();
          }}
          title='save current project snapshot.'
        >
          + save.
        </button>
      </div>

      <div class={clsx(sectionScrollArea, snapshotsScrollArea)}>
        <div class={snapshotsContainer}>
          <Show when={sortedSnapshotIds().length > 0} fallback={<Nothing>no snapshots.</Nothing>}>
            <For each={sortedSnapshotIds()}>{(id) => <SnapshotItem snapshotId={id} />}</For>
          </Show>
        </div>
      </div>
    </SectionItem>
  );
};

const itemHeader = css`
  display: flex;
  flex-direction: row;
  width: 100%;
  &:hover > p {
    color: var(--color-active);
  }
`;
const itemName = css`
  font-family: ZFB21;
  text-transform: uppercase;
  margin-right: auto;
`;
const agoText = css`
  opacity: 0.75;
  white-space: nowrap;
  margin-right: 8px;
`;
const itemContent = css`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 4px;
`;
const itemDescription = css`
  color: var(--color-muted);
`;
const thumbCanvas = css`
  width: 150px;
  border: 1px solid var(--color-canvas-border);
  transform-origin: 0 0;
  background-color: var(--color-canvas);
  background-image: url(/assets/patterns/CheckerboardPattern.svg);
  background-size: 16px 16px;
  background-position:
    0 0,
    8px 8px;
  margin: 8px 0;
  align-self: end;
  image-rendering: pixelated;
`;
const itemButtonContainer = css`
  display: flex;
  flex-direction: row;
  justify-content: right;
  gap: 8px;
`;

const SnapshotItem: Component<{ snapshotId: string }> = (props) => {
  const snapshot = createMemo(() => {
    snapshotsRev();
    return project.snapshots.get(props.snapshotId);
  });

  let canvasRef: HTMLCanvasElement | undefined;

  const loadThumbnail = () => {
    const current = project.snapshots.get(props.snapshotId);
    if (!canvasRef || !current?.thumbnail) return;
    const decoded = project.snapshots.getThumbnailRgba(current);
    if (!decoded) return;
    const ctx = canvasRef.getContext('2d');
    if (ctx) {
      ctx.putImageData(new ImageData(decoded.rgba as Uint8ClampedArray<ArrayBuffer>, decoded.width, decoded.height), 0, 0);
      const tr = decoded.height / decoded.width;
      canvasRef.style.height = `${canvasRef.clientWidth * tr}px`;
    }
  };

  const unloadThumbnail = () => {
    const current = project.snapshots.get(props.snapshotId);
    if (canvasRef && current?.thumbnail) {
      const ctx = canvasRef.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, current.thumbnail.width, current.thumbnail.height);
      }
    }
  };

  const initialCreatedAt = project.snapshots.get(props.snapshotId)?.createdAt ?? Date.now();
  const { saveTimeText } = useTimeAgoText(initialCreatedAt);

  return (
    <Show when={snapshot()}>
      {(current) => {
        const createdAt = () => new Date(current().createdAt);
        return (
          <FoldBox
            titleContent={
              <div class={itemHeader}>
                <p class={itemName}>{current().name}</p>
                <p class={agoText}>{saveTimeText()}</p>
              </div>
            }
            onToggle={(opened) => {
              if (opened) loadThumbnail();
              else unloadThumbnail();
            }}
          >
            <div class={itemContent}>
              <p class={itemDescription}>{current().description ?? '[ no description ]'}</p>
              <p class={itemDescription}>
                {createdAt().toLocaleDateString()} {createdAt().toLocaleTimeString()}
              </p>
              <p class={itemDescription}>
                {current().canvasSize.width}x{current().canvasSize.height}
              </p>
              <Show when={current().thumbnail}>
                {(thumb) => (
                  <canvas id={current().id} class={thumbCanvas} ref={(ref) => (canvasRef = ref)} width={thumb().width} height={thumb().height} />
                )}
              </Show>

              <div class={itemButtonContainer}>
                <button
                  onClick={async () => {
                    const snap = project.snapshots.get(props.snapshotId);
                    if (snap) await loadSnapshot(snap, { backup: false });
                  }}
                >
                  restore.
                </button>
                <button
                  class={errorButton}
                  onClick={async () => {
                    const snap = project.snapshots.get(props.snapshotId);
                    if (snap) await deleteSnapshot(snap);
                  }}
                >
                  delete.
                </button>
              </div>
            </div>
          </FoldBox>
        );
      }}
    </Show>
  );
};

export default Snapshots;

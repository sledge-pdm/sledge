import { css } from '@acab/ecsstatic';
import { clsx, NamedSnapshotV3 } from '@sledge-pdm/core';
import { FoldBox, Nothing } from '@sledge-pdm/ui';
import { Component, createMemo, createSignal, For, Show } from 'solid-js';
import SectionItem from '~/components/section/SectionItem';
import { projectSession } from '~/engine';
import { deleteSnapshot, loadSnapshot, registerCurrentProjectSnapshot } from '~/features/snapshot';
import { projectStore } from '~/stores/RuntimeProjectStore';
import { enabledButton, errorButton } from '~/styles/styles';
import { useTimeAgoText } from '~/utils/TimeUtils';
import { sectionContent } from '../SectionStyles';

const snapshotSectionContent = css`
  margin-top: 8px;
  gap: 8px;
`;
const buttonsContainer = css`
  display: flex;
  flex-direction: row;
  gap: 8px;
  justify-content: end;
  margin-bottom: 4px;
`;
const snapshotsContainer = css`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const Snapshots: Component = () => {
  const [backupBeforeRestore] = createSignal(false);

  const sortedSnapshots = createMemo(() => projectStore.snapshots.toSorted((a, b) => b.createdAt - a.createdAt));

  return (
    <SectionItem title='snapshots.'>
      <div class={clsx(sectionContent, snapshotSectionContent)}>
        <div class={buttonsContainer}>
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

        <div class={snapshotsContainer}>
          <Show when={projectStore.snapshots.length > 0} fallback={<Nothing>no snapshots.</Nothing>}>
            <For each={sortedSnapshots()}>
              {(snapshot) => {
                return (
                  <SnapshotItem
                    snapshot={snapshot}
                    onRestore={async () => {
                      await loadSnapshot(snapshot, {
                        backup: backupBeforeRestore(),
                      });
                    }}
                    onDelete={async () => {
                      await deleteSnapshot(snapshot);
                    }}
                  />
                );
              }}
            </For>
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

const SnapshotItem: Component<{ snapshot: NamedSnapshotV3; onRestore?: () => void; onDelete?: () => void }> = (props) => {
  const snapshot = props.snapshot;
  const thumbnail = snapshot.thumbnail;

  let canvasRef: HTMLCanvasElement;

  const loadThumbnail = () => {
    if (!canvasRef || !thumbnail) return;
    const decoded = projectSession.getSnapshotThumbnailRgba(snapshot);
    if (!decoded) return;
    const ctx = canvasRef.getContext('2d');
    if (ctx) {
      const clamped = new Uint8ClampedArray(decoded.rgba.byteLength);
      clamped.set(decoded.rgba);
      ctx.putImageData(new ImageData(clamped, decoded.width, decoded.height), 0, 0);
      const tr = decoded.height / decoded.width;
      canvasRef.style.height = `${canvasRef.clientWidth * tr}px`;
    }
  };

  const unloadThumbnail = () => {
    if (canvasRef && thumbnail) {
      const ctx = canvasRef.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, thumbnail.width, thumbnail.height);
      }
    }
  };

  const createdAt = new Date(snapshot.createdAt);
  const { saveTimeText } = useTimeAgoText(snapshot.createdAt);

  return (
    <FoldBox
      titleContent={
        <div class={itemHeader}>
          <p class={itemName}>{snapshot.name}</p>
          <p class={agoText}>{saveTimeText()}</p>
        </div>
      }
      onToggle={(opened) => {
        if (opened) loadThumbnail();
        else unloadThumbnail();
      }}
    >
      <div class={itemContent}>
        <p class={itemDescription}>{snapshot.description ?? '[ no description ]'}</p>
        <p class={itemDescription}>
          {createdAt.toLocaleDateString()} {createdAt.toLocaleTimeString()}
        </p>
        <p class={itemDescription}>
          {snapshot.state.canvasSize.width}x{snapshot.state.canvasSize.height}
        </p>
        <Show when={thumbnail}>
          <canvas id={snapshot.id} class={thumbCanvas} ref={(ref) => (canvasRef = ref)} width={thumbnail!.width} height={thumbnail!.height} />
        </Show>

        <div class={itemButtonContainer}>
          <button onClick={props.onRestore}>restore.</button>
          <button class={errorButton} onClick={props.onDelete}>
            delete.
          </button>
        </div>
      </div>
    </FoldBox>
  );
};

export default Snapshots;

import { css } from '@acab/ecsstatic';
import { Button, Nothing, SparkLine } from '@sledge-pdm/ui';
import { Component, createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import SectionItem from '~/components/section/SectionItem';
import { sectionContent, sectionSubCaption } from '~/components/section/SectionStyles';
import { formatBytes, perfCollector, type PerfLiveSnapshot, type PerfLogDocument, type PerfOpRecord, type ProcessMemoryInfo } from '~/features/perf';
import { openPerfLogsDirectory, savePerfDocumentWithDialog } from '~/features/perf/PerfExporter';
import { fetchProcessMemory } from '~/features/perf/runtimeBridge';
import { globalConfig } from '~/stores/GlobalStores';
import { accentedButton } from '~/styles/styles';
import { revealInFileBrowser } from '~/utils/NativeOpener';
import { core } from '~/utils/platform';

const perfContent = css`
  gap: 8px;
`;

const row = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
`;

const labelInput = css`
  width: 100%;
  box-sizing: border-box;
  padding: 2px 4px;
  font-family: PM10;
  font-size: 10px;
  line-height: 12px;
  letter-spacing: 1px;
  color: var(--color-on-background);
  background-color: transparent;
  border: none;
  border-bottom: 1px solid var(--color-border);
  outline: none;

  &:focus {
    border-bottom-color: var(--color-accent);
  }

  &:disabled {
    opacity: 0.5;
  }
`;

const recordingBanner = css`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border: 1px solid var(--color-accent);
  background-color: var(--color-surface);
`;

const recordingTitle = css`
  font-family: ZFB03B;
  font-size: 8px;
  line-height: 12px;
  color: var(--color-accent);
`;

const recordingNote = css`
  font-family: ZFB03;
  font-size: 8px;
  line-height: 12px;
  color: var(--color-on-background-secondary);
`;

const metricGrid = css`
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 12px;
  align-items: baseline;
`;

const metricKey = css`
  font-family: ZFB03;
  font-size: 8px;
  line-height: 12px;
  color: var(--color-on-background-secondary);
  opacity: 0.85;
  white-space: nowrap;
`;

const metricVal = css`
  font-family: ZFB09;
  font-size: 8px;
  line-height: 12px;
  color: var(--color-on-background);
  text-align: right;
  word-break: break-all;
`;

const sparkRow = css`
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 0;
`;

const savedPathLink = css`
  font-family: PM10;
  font-size: 10px;
  line-height: 12px;
  letter-spacing: 1px;
  color: var(--color-on-background-secondary);
  overflow-wrap: anywhere;
  cursor: pointer;
  text-decoration: underline;

  &:hover {
    color: var(--color-accent);
  }
`;

const statusText = css`
  font-family: ZFB03;
  font-size: 8px;
  line-height: 12px;
  color: var(--color-on-background-secondary);
`;

const opList = css`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const opCard = css`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
  border: 1px solid var(--color-border-secondary);
  background-color: var(--color-surface);
`;

const opHeader = css`
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
`;

const opKind = css`
  font-family: ZFB03B;
  font-size: 8px;
  line-height: 12px;
  color: var(--color-on-background);
`;

const opDur = css`
  font-family: ZFB09;
  font-size: 8px;
  line-height: 12px;
  color: var(--color-accent);
  white-space: nowrap;
`;

const opDetail = css`
  font-family: ZFB03;
  font-size: 8px;
  line-height: 12px;
  color: var(--color-on-background-secondary);
  overflow-wrap: anywhere;
`;

const SPARK_LEN = 24;
const LIVE_POLL_MS = 250;
const RECORD_POLL_MS = 500;
const RSS_POLL_MS = 2000;

const Performance: Component = () => {
  const [snapshot, setSnapshot] = createSignal<PerfLiveSnapshot>(perfCollector.getLiveSnapshot());
  const [processMem, setProcessMem] = createSignal<ProcessMemoryInfo | null>(null);
  const [label, setLabel] = createSignal('');
  const [isRecording, setIsRecording] = createSignal(perfCollector.isRecording());
  const [recordStatus, setRecordStatus] = createSignal<{ elapsedMs: number; frames: number; ops: number }>({
    elapsedMs: 0,
    frames: 0,
    ops: 0,
  });
  const [isBusySaving, setIsBusySaving] = createSignal(false);
  const [lastDoc, setLastDoc] = createSignal<PerfLogDocument | null>(perfCollector.getLastDocument());
  const [lastSavedPath, setLastSavedPath] = createSignal<string | undefined>(undefined);
  const [statusMessage, setStatusMessage] = createSignal<string>('');

  const [dtHistory, setDtHistory] = createSignal<number[]>([]);
  const [heapHistory, setHeapHistory] = createSignal<number[]>([]);

  const [accentHex, setAccentHex] = createSignal<string>('#FF0000');
  createEffect(() => {
    globalConfig.general.theme;
    const rootEl = document.querySelector(':root');
    if (rootEl) {
      const val = getComputedStyle(rootEl).getPropertyValue('--color-accent').trim();
      if (val) setAccentHex(val);
    }
  });

  let liveTimer: number | undefined;
  let rssTimer: number | undefined;
  let recordTimer: number | undefined;
  let rssInFlight = false;
  let disposed = false;

  const stopAllTimers = () => {
    if (liveTimer !== undefined) {
      window.clearInterval(liveTimer);
      liveTimer = undefined;
    }
    if (rssTimer !== undefined) {
      window.clearInterval(rssTimer);
      rssTimer = undefined;
    }
    if (recordTimer !== undefined) {
      window.clearInterval(recordTimer);
      recordTimer = undefined;
    }
  };

  const pollRss = async () => {
    if (disposed || rssInFlight || perfCollector.isRecording() || !document.hasFocus()) return;
    rssInFlight = true;
    try {
      const mem = await fetchProcessMemory();
      if (!disposed) setProcessMem(mem);
    } finally {
      rssInFlight = false;
    }
  };

  const pollLive = () => {
    if (disposed || perfCollector.isRecording()) return;
    const snap = perfCollector.getLiveSnapshot();
    setSnapshot(snap);
    setDtHistory((prev) => [...prev, snap.frameDtAvgMs].slice(-SPARK_LEN));
    const heapMb = snap.jsHeapUsedBytes !== null ? snap.jsHeapUsedBytes / (1024 * 1024) : 0;
    setHeapHistory((prev) => [...prev, heapMb].slice(-SPARK_LEN));
  };

  const startLiveTimers = () => {
    stopAllTimers();
    if (disposed) return;
    pollLive();
    void pollRss();
    liveTimer = window.setInterval(pollLive, LIVE_POLL_MS);
    rssTimer = window.setInterval(() => void pollRss(), RSS_POLL_MS);
  };

  const startRecordTimer = () => {
    stopAllTimers();
    if (disposed) return;
    const tick = () => {
      if (disposed) return;
      const snap = perfCollector.getLiveSnapshot(0);
      setRecordStatus({
        elapsedMs: snap.recordElapsedMs,
        frames: snap.recordFrameCount,
        ops: snap.recordOpCount,
      });
    };
    tick();
    recordTimer = window.setInterval(tick, RECORD_POLL_MS);
  };

  onMount(() => {
    if (perfCollector.isRecording()) {
      setIsRecording(true);
      startRecordTimer();
    } else {
      startLiveTimers();
    }
  });

  onCleanup(() => {
    disposed = true;
    stopAllTimers();
  });

  const handleToggleRecord = async () => {
    if (isBusySaving()) return;
    if (!perfCollector.isRecording()) {
      setStatusMessage('');
      perfCollector.startRecording(label());
      setIsRecording(true);
      startRecordTimer();
      return;
    }

    setIsBusySaving(true);
    try {
      const doc = await perfCollector.stopRecording();
      if (disposed) return;
      setIsRecording(false);
      startLiveTimers();
      if (!doc) return;
      setLastDoc(doc);
      setSnapshot(perfCollector.getLiveSnapshot());
      const res = await savePerfDocumentWithDialog(doc);
      if (disposed) return;
      if (res.saved) {
        setLastSavedPath(res.path);
        setStatusMessage(`saved ${doc.ops.length} ops / ${doc.frames.count} frames.`);
      } else if (res.cancelled) {
        setStatusMessage(`recording kept in memory (${doc.ops.length} ops / ${doc.frames.count} frames).`);
      } else {
        setStatusMessage('failed to save recording.');
      }
    } finally {
      if (!disposed) setIsBusySaving(false);
    }
  };

  const handleDumpRecent = async () => {
    if (isBusySaving() || isRecording()) return;
    setIsBusySaving(true);
    try {
      const doc = await perfCollector.dumpRecent(30, label());
      if (disposed || !doc) return;
      setLastDoc(doc);
      const res = await savePerfDocumentWithDialog(doc);
      if (disposed) return;
      if (res.saved) {
        setLastSavedPath(res.path);
        setStatusMessage(`dumped ${doc.ops.length} ops / ${doc.frames.count} frames.`);
      } else if (res.cancelled) {
        setStatusMessage(`dump kept in memory (${doc.ops.length} ops / ${doc.frames.count} frames).`);
      } else {
        setStatusMessage('failed to save dump.');
      }
    } finally {
      if (!disposed) setIsBusySaving(false);
    }
  };

  const handleSaveLast = async () => {
    const doc = lastDoc();
    if (!doc || isBusySaving()) return;
    setIsBusySaving(true);
    try {
      const res = await savePerfDocumentWithDialog(doc);
      if (disposed) return;
      if (res.saved) {
        setLastSavedPath(res.path);
        setStatusMessage(`saved ${doc.ops.length} ops / ${doc.frames.count} frames.`);
      }
    } finally {
      if (!disposed) setIsBusySaving(false);
    }
  };

  const snap = () => snapshot();

  return (
    <>
      <SectionItem id='performance.capture' title='capture.' sizing='fixed'>
        <div class={`${sectionContent} ${perfContent}`}>
          <input
            type='text'
            class={labelInput}
            placeholder='session label (e.g. sp7-brush64)'
            value={label()}
            disabled={isRecording() || isBusySaving()}
            onInput={(e) => setLabel(e.currentTarget.value)}
          />

          <div class={row}>
            <Button class={isRecording() ? accentedButton : undefined} disabled={isBusySaving()} onClick={() => void handleToggleRecord()}>
              {isRecording() ? 'stop & save.' : 'record.'}
            </Button>
            <Button disabled={isRecording() || isBusySaving()} onClick={() => void handleDumpRecent()}>
              dump 30s.
            </Button>
            <Show when={lastDoc()}>
              <Button disabled={isRecording() || isBusySaving()} onClick={() => void handleSaveLast()}>
                save last.
              </Button>
            </Show>
            <Show when={core.isTauri()}>
              <Button disabled={isBusySaving()} onClick={() => void openPerfLogsDirectory()}>
                open folder.
              </Button>
            </Show>
          </div>

          <Show when={isRecording()}>
            <div class={recordingBanner}>
              <p class={recordingTitle}>recording... {(recordStatus().elapsedMs / 1000).toFixed(1)}s</p>
              <p class={recordingNote}>
                frames: {recordStatus().frames} / ops: {recordStatus().ops}
                <br />
                live charts paused during recording.
              </p>
            </div>
          </Show>

          <Show when={statusMessage()}>
            <p class={statusText}>{statusMessage()}</p>
          </Show>

          <Show when={lastSavedPath()}>
            {(savedPath) => (
              <a
                class={savedPathLink}
                title='click to reveal in file browser.'
                onClick={() => {
                  if (core.isTauri()) {
                    void revealInFileBrowser(savedPath());
                  }
                }}
              >
                {savedPath()}
              </a>
            )}
          </Show>
        </div>
      </SectionItem>

      <SectionItem id='performance.metrics' title='live metrics.' sizing='fixed' expandable>
        <div class={`${sectionContent} ${perfContent}`}>
          <p class={sectionSubCaption}>frame</p>
          <div class={sparkRow}>
            <SparkLine length={SPARK_LEN} height={24} lengthMult={4} color={accentHex()} values={dtHistory()} min={16.7} />
            <p class={metricVal}>{snap().fps.toFixed(1)} fps</p>
          </div>
          <div class={metricGrid}>
            <p class={metricKey}>dt avg / p95</p>
            <p class={metricVal}>
              {snap().frameDtAvgMs.toFixed(1)} / {snap().frameDtP95Ms.toFixed(1)} ms
            </p>
            <p class={metricKey}>dropped (&gt;20ms)</p>
            <p class={metricVal}>{snap().frameDropped16ms}</p>
            <p class={metricKey}>compose cpu</p>
            <p class={metricVal}>{snap().lastComposeMs.toFixed(2)} ms</p>
            <p class={metricKey}>gpu timer</p>
            <p class={metricVal}>{snap().gpuTimerSupported ? (snap().lastGpuMs !== null ? `${snap().lastGpuMs!.toFixed(2)} ms` : 'ready') : 'n/a'}</p>
          </div>

          <p class={sectionSubCaption}>memory</p>
          <div class={sparkRow}>
            <SparkLine length={SPARK_LEN} height={24} lengthMult={4} color={accentHex()} values={heapHistory()} min={0} />
            <p class={metricVal}>{formatBytes(snap().jsHeapUsedBytes)}</p>
          </div>
          <div class={metricGrid}>
            <p class={metricKey}>js heap</p>
            <p class={metricVal}>
              {formatBytes(snap().jsHeapUsedBytes)} / {formatBytes(snap().jsHeapTotalBytes)}
            </p>
            <Show when={core.isTauri()}>
              <p class={metricKey}>process rss</p>
              <p class={metricVal}>{formatBytes(processMem()?.total_bytes)}</p>
              <p class={metricKey}>rss main / child</p>
              <p class={metricVal}>
                {formatBytes(processMem()?.main_bytes)} / {formatBytes(processMem()?.children_bytes)}
              </p>
            </Show>
            <p class={metricKey}>cpu tiles</p>
            <p class={metricVal}>
              {snap().engineCpuTiles} ({formatBytes(snap().engineCpuRawBytes)})
            </p>
            <p class={metricKey}>gpu tiles (est.)</p>
            <p class={metricVal}>
              {snap().engineGpuHotRgbaTiles} rgba / {snap().engineGpuHotR8Tiles} r8 ({formatBytes(snap().engineGpuEstimatedBytes)})
            </p>
          </div>

          <p class={sectionSubCaption}>render / cache</p>
          <div class={metricGrid}>
            <p class={metricKey}>draw calls</p>
            <p class={metricVal}>{snap().lastDrawCalls}</p>
            <p class={metricKey}>recomp / eval</p>
            <p class={metricVal}>
              {snap().lastTilesRecomposed} / {snap().lastTilesEvaluated} (hit {snap().lastTilesCacheHit})
            </p>
            <p class={metricKey}>overlay uploads</p>
            <p class={metricVal}>{snap().lastOverlayUploads}</p>
            <p class={metricKey}>gpu up / evict</p>
            <p class={metricVal}>
              {snap().engineGpuTotalUploads} / {snap().engineGpuTotalEvictions}
            </p>
          </div>
        </div>
      </SectionItem>

      <SectionItem id='performance.ops' title={`recent ops (${snap().recentOps.length}).`} sizing='fill' scrollable expandable minHeight={140}>
        <div class={`${sectionContent} ${perfContent}`}>
          <Show when={snap().recentOps.length > 0} fallback={<Nothing>no operations captured yet.</Nothing>}>
            <div class={opList}>
              <For each={snap().recentOps}>
                {(op) => {
                  const paramsStr = formatOpParams(op);
                  const phasesStr = formatOpPhases(op);
                  const frameStr = formatOpFrameLine(op);
                  return (
                    <div class={opCard}>
                      <div class={opHeader}>
                        <p class={opKind}>
                          {op.kind}
                          {paramsStr ? ` (${paramsStr})` : ''}
                        </p>
                        <p class={opDur}>{op.durMs.toFixed(1)} ms</p>
                      </div>
                      <Show when={phasesStr}>
                        <p class={opDetail}>{phasesStr}</p>
                      </Show>
                      <Show when={frameStr}>
                        <p class={opDetail}>{frameStr}</p>
                      </Show>
                    </div>
                  );
                }}
              </For>
            </div>
          </Show>
        </div>
      </SectionItem>
    </>
  );
};

export default Performance;

function formatOpParams(op: PerfOpRecord): string {
  const parts: string[] = [];
  if (op.kind === 'draw.stroke') {
    if (op.params.brushSize !== undefined) parts.push(`${op.params.brushSize}px`);
    if (op.params.brushShape) parts.push(String(op.params.brushShape));
    if (op.params.touchedTiles !== undefined) parts.push(`${op.params.touchedTiles}t`);
    if (op.params.eventCount !== undefined) parts.push(`${op.params.eventCount}ev`);
  } else if (op.params.effectName) {
    parts.push(String(op.params.effectName));
    if (op.params.backend) parts.push(String(op.params.backend));
  } else if (op.params.format) {
    parts.push(String(op.params.format));
    if (typeof op.params.bytes === 'number') parts.push(formatBytes(op.params.bytes));
  } else if (op.params.layerCount !== undefined) {
    parts.push(`${op.params.layerCount} layers`);
  }
  return parts.join(' ');
}

function formatOpPhases(op: PerfOpRecord): string {
  const entries = Object.entries(op.phases);
  if (entries.length === 0) return '';
  return entries
    .sort((a, b) => b[1].sumMs - a[1].sumMs)
    .slice(0, 5)
    .map(([name, st]) => `${name} ${st.sumMs.toFixed(1)}ms`)
    .join(' / ');
}

function formatOpFrameLine(op: PerfOpRecord): string {
  const fs = op.frameSummary;
  const parts: string[] = [];
  if (fs.dtMs) parts.push(`dt p95 ${fs.dtMs.p95.toFixed(1)}ms`);
  if (fs.inputToFrameMs) parts.push(`lag p95 ${fs.inputToFrameMs.p95.toFixed(1)}ms`);
  if (fs.gpuMs) parts.push(`gpu p95 ${fs.gpuMs.p95.toFixed(2)}ms`);
  if (fs.dropped16ms > 0) parts.push(`drop ${fs.dropped16ms}`);
  if (op.counters.tilesRecomposed > 0) parts.push(`recomp ${op.counters.tilesRecomposed}`);
  if (op.counters.overlayUploads > 0) parts.push(`ovUp ${op.counters.overlayUploads}`);
  return parts.join(' | ');
}

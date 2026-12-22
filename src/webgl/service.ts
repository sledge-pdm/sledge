import { createSignal } from 'solid-js';
import { markCanvasRenderDirty } from '~/engine';

export function requestCanvasRender(_context?: string): void {
  markCanvasRenderDirty();
}

const [renderPaused, setRenderPaused] = createSignal(false);
const [resumeRenderRev, setResumeRenderRev] = createSignal(0);

export const isCanvasRenderPaused = renderPaused;
export { setRenderPaused as setCanvasRenderPaused };
export const getCanvasResumeRev = resumeRenderRev;

export function requestCanvasResume(): void {
  setRenderPaused(false);
  setResumeRenderRev((v) => v + 1);
}

import { eventBus } from '~/utils/EventBus';

export function requestCanvasRender(context?: string) {
  eventBus.emit('webgl:requestUpdate', {
    context: context ?? 'unknown context',
  });
}

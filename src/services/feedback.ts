import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createFeedback(_deps: AreaDeps): { feedback: PodServices['feedback']; clear?(): void; stop?(): void } {
  return { feedback: { open: notReady, answer: notReady, close: notReady } };
}

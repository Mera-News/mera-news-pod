import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createActivity(_deps: AreaDeps): { activity: PodServices['activity']; clear?(): void; stop?(): void } {
  return { activity: { figures: notReady, opened: notReady } };
}

import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createFeed(_deps: AreaDeps): { feed: PodServices['feed']; clear?(): void; stop?(): void } {
  return { feed: { open: notReady, seen: notReady, counts: notReady, refresh: notReady } };
}

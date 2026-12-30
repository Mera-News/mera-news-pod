import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createPublications(_deps: AreaDeps): { publications: PodServices['publications']; clear?(): void; stop?(): void } {
  return { publications: { page: notReady, articles: notReady, history: notReady, mine: notReady, find: notReady, ofCountry: notReady, set: notReady, keep: notReady, notYet: notReady, dropCountry: notReady } };
}

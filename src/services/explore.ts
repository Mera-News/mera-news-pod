import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createExplore(_deps: AreaDeps): { explore: PodServices['explore']; clear?(): void; stop?(): void } {
  return { explore: { tabs: notReady, add: notReady, remove: notReady, order: notReady, list: notReady, findPlaces: notReady, findPublications: notReady, search: notReady } };
}

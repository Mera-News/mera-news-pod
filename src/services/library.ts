import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createLibrary(_deps: AreaDeps): { library: PodServices['library']; clear?(): void; stop?(): void } {
  return { library: { saved: notReady, setGroupBy: notReady, save: notReady, unsave: notReady, export: notReady } };
}

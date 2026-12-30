import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createSetup(_deps: AreaDeps): { setup: PodServices['setup']; clear?(): void; stop?(): void } {
  return { setup: { state: notReady, go: notReady, finish: notReady } };
}

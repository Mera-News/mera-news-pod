import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createNav(_deps: AreaDeps): { nav: PodServices['nav']; clear?(): void; stop?(): void } {
  return { nav: { dots: notReady } };
}

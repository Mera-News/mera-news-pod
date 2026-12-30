import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createChanges(_deps: AreaDeps): { changes: PodServices['changes']; clear?(): void; stop?(): void } {
  return { changes: { list: notReady, undo: notReady } };
}

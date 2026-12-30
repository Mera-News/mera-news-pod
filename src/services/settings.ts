import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createSettings(_deps: AreaDeps): { settings: PodServices['settings']; clear?(): void; stop?(): void } {
  return { settings: { prefs: notReady, setPrefs: notReady, notify: notReady, setNotify: notReady, data: notReady, table: notReady, exportHistory: notReady, clear: notReady } };
}

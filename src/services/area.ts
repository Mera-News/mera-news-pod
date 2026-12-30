// What every area service is built with. An area is one file, `create<Area>(deps)`, answering
// `{ <area>, clear?, stop? }`: `clear` forgets what it holds in memory, `stop` ends its work.
import type { PodPaths } from '../config';
import type { Level } from '../host/telemetry';
import type { PodServices } from '../plugin-api';
import { PodError } from './ledger';

export interface AreaDeps {
  paths: PodPaths;
  /** Not the pod's guarded fetch: only for testing an AI service or a news source, at the address given. */
  fetch: typeof fetch;
  log(level: Level, line: string): void;
  /** Every other service, read at call time. */
  services: PodServices;
  hasAi(): boolean;
  /** Article ids of the stories the person's AI app turned down. */
  leftOut(): Set<string>;
  /** Forgets every verdict of the person's AI app, in the order of its own writes. */
  clearVerdicts(): Promise<void>;
  /** Forgets every open Feed and every Undo, after the data they stand on was cleared. */
  dropAll(): void;
  /** Sends one `changed` event, for a change no table shows. */
  poke(): void;
  /** Starts a read; answers as `reading.readNow`. */
  readNow(): Promise<string>;
}

/** A member whose code is not written yet. */
export const notReady = async (): Promise<never> => {
  throw new PodError('not_ready', 'This is not ready yet.', 'update the pod');
};

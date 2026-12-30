// What every area service is built with. An area is one file, `create<Area>(deps)`, answering
// `{ <area>, clear?, stop? }`: `clear` forgets what it holds in memory, `stop` ends its work.
import type { PodPaths } from '../config';
import type { Level } from '../host/telemetry';
import type { PodProblem, PodServices } from '../plugin-api';
import { client } from './client';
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
  /** What keeps the pod from reading, from this computer alone: no request, and nothing is written. */
  problems(): Promise<{ problems: PodProblem[]; lastRunAt: string | null }>;
  /** Starts a read; answers as `reading.readNow`. */
  readNow(): Promise<string>;
}

/** The client turns country codes one way only. */
export function alpha2Of(alpha3: string): string | null {
  const { alpha2ToAlpha3 } = client<{ alpha2ToAlpha3(alpha2: string): string | null }>('explore/scopes');
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const a of A) for (const b of A) if (alpha2ToAlpha3(a + b) === alpha3) return a + b;
  return null;
}

/** A member whose code is not written yet. */
export const notReady = async (): Promise<never> => {
  throw new PodError('not_ready', 'This is not ready yet.', 'update the pod');
};

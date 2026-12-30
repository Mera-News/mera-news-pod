// What Mera is doing on one fact right now, and how far the fact card's bar is. Pure (the Mera News
// app's fact-work, without the phone's on-device, daily limit and offline states).
import type { FactProgress } from './fact-progress';

export type WorkState = 'finding' | 'fetching' | 'reading' | 'writing' | 'waiting';

export interface FactWork {
  state: WorkState | null;
  moving: boolean;
  bar: 'segment' | 'share' | 'none';
  /** Read so far, 0 to 1. */
  share: number;
}

const NO_WORK: FactWork = { state: null, moving: false, bar: 'none', share: 0 };

/** The scoring run under way, by suggestion id (the client's `RelevanceRun`). */
export interface RelevanceRun {
  runKey: string;
  total: ReadonlySet<string>;
  known: ReadonlySet<string>;
  reading: ReadonlySet<string>;
}

export interface FactWorkInput {
  progress: FactProgress | null;
  ids: readonly string[];
  run: RelevanceRun | null;
  /** Articles whose reason is being written. */
  writing: ReadonlySet<string>;
  syncStartedAt: number | null;
  /** When the topics landed. */
  topicsAt: number;
  /** The fact has a story still to be read. */
  unscored: boolean;
}

export function factWork(f: FactWorkInput): FactWork {
  if (f.progress === 'finding') return { state: 'finding', moving: true, bar: 'none', share: 0 };
  if (f.progress === 'fetching') {
    const on = f.syncStartedAt !== null && f.syncStartedAt >= f.topicsAt;
    return { state: 'fetching', moving: on, bar: on ? 'segment' : 'none', share: 0 };
  }
  if (f.progress) return NO_WORK;
  const { run } = f;
  const total = run ? f.ids.filter((id) => run.total.has(id)) : [];
  const known = total.filter((id) => run!.known.has(id)).length;
  const share = total.length ? known / total.length : 0;
  if (run && f.ids.some((id) => run.reading.has(id))) return { state: 'reading', moving: true, bar: share > 0 ? 'share' : 'segment', share };
  const left = f.unscored ? share : 1;
  if (f.ids.some((id) => f.writing.has(id))) return { state: 'writing', moving: true, bar: 'none', share: left };
  if (total.length > known) return { state: 'waiting', moving: false, bar: share > 0 ? 'share' : 'none', share };
  return { ...NO_WORK, share: f.unscored ? 0 : 1 };
}

/** The bar never goes back within a run: new articles joining hold it until the truth passes it. */
export function neverBack(kept: Map<string, { run: string; share: number }>, factId: string, run: string, work: FactWork): FactWork {
  if (work.bar === 'none') {
    kept.delete(factId);
    return work;
  }
  const before = kept.get(factId);
  const share = before?.run === run ? Math.max(before.share, work.share) : work.share;
  kept.set(factId, { run, share });
  return share > 0 ? { ...work, bar: 'share', share } : work;
}

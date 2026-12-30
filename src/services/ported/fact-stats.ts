// The numbers on a fact card, from that fact's row of the Feed's selector. Pure (the Mera News app's
// fact-stats).
import { client } from '../client';

export interface StatsStory {
  readonly firstPubDate: string;
  readonly createdAt?: string;
  readonly relevance?: number | null;
  readonly status: string;
  readonly scoreFailedAt?: number | null;
}

export interface FactStats {
  /** Unread and scored; emergency is high. */
  high: number;
  medium: number;
  low: number;
  /** The three above, plus unread ones Mera has not read. */
  unread: number;
  /** Of those, the ones still waiting for their first try. */
  waiting: number;
  /** Newest unread, publication time. */
  newestMs: number | null;
  /** Newest of all, else the topics' last signal. Null: it never had a story. */
  lastNewMs: number | null;
}

export function factStats(stories: readonly StatsStory[], isRead: (s: StatsStory) => boolean, lastSignalMs: number | null): FactStats {
  const { isNotRead } = client<{ isNotRead(s: StatsStory): boolean }>('feed-ordering/pending-visibility');
  const { bandOf } = client<{ bandOf(relevance: number | null | undefined): string }>('news-harness/feed-select/ownership');
  const s: FactStats = { high: 0, medium: 0, low: 0, unread: 0, waiting: 0, newestMs: null, lastNewMs: null };
  for (const story of stories) {
    const ms = Date.parse(story.firstPubDate) || Date.parse(story.createdAt ?? '') || null;
    if (ms !== null && ms > (s.lastNewMs ?? 0)) s.lastNewMs = ms;
    if (isRead(story)) continue;
    s.unread += 1;
    if (ms !== null && ms > (s.newestMs ?? 0)) s.newestMs = ms;
    if (isNotRead(story)) {
      if (story.scoreFailedAt == null) s.waiting += 1;
      continue;
    }
    const band = bandOf(story.relevance);
    if (band === 'EMERGENCY' || band === 'HIGH') s.high += 1;
    else if (band === 'MEDIUM') s.medium += 1;
    else if (band === 'LOW') s.low += 1;
  }
  s.lastNewMs ??= lastSignalMs;
  return s;
}

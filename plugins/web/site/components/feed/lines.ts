// What the Feed says, worked out from the pod's replies. Nothing here counts or orders anything itself.
import type { NewsSign } from '@/components/news-server/sign';
import type { FeedCounts, FeedPage, FeedRow } from '@/lib/api';
import { number } from '@/lib/format';
import { t } from '@/lib/i18n';

export interface BarLine {
  text: string;
  /** Something is in the way: the line takes the second ink. */
  stuck: boolean;
  action: NewsSign['action'];
}

export function barLine(page: Pick<FeedPage, 'bar' | 'total'>, sign: NewsSign | null): BarLine {
  if (sign) return { text: sign.text, stuck: true, action: sign.action };
  const { line, count } = page.bar;
  const say = (text: string, stuck = false): BarLine => ({ text, stuck, action: null });
  if (line === 'news') return say(t('feed.bar.cantReach'), true);
  if (line === 'ai') return say(t('web.feed.aiDown'), true);
  if (line === 'updating') return say(t('feedStatus.modeProcessing'));
  // Older stories still stand below: a status, never "no articles".
  if (!count && page.total) return say(t('feedStatus.idle'));
  return say(t('feed.bar.articles', { count, formatted: number(count) }));
}

/** Whether a scoring run with a total is going: the only time there is a progress line. */
export const isScoring = (p: FeedPage['progress']): p is NonNullable<FeedPage['progress']> => !!p && p.total > 0 && (p.stage === 'analysing' || p.stage === 'summarising');

const counted = (count: number) => ({ count, formatted: number(count) });

/** The panel's full message and its counts sentence. A message that carries the counts stands alone. */
export function panelTexts(c: FeedCounts | null, running: boolean): { message: string; sentence: string } {
  if (!c) return { message: '', sentence: '' };
  const published = c.published ? t('feed.statsPublished', counted(c.published)) : '';
  const analysed = t('feed.statsAnalysed', counted(c.analysed));
  const sentence = !published
    ? ''
    : !c.analysed
      ? t('feed.statsPublishedPending', counted(c.published!))
      : [published, analysed, t('feed.statsArticles', counted(c.relevant)), t('feed.statsRead', counted(c.read))].join(' ');
  if (c.problem) return { message: c.problem.message, sentence };
  // "Could not" is only true once a read has run and none is running now.
  if (running || !c.lastRunAt || c.published === null) return { message: '', sentence };
  if (!c.published) return { message: t('feed.statsZeroFetched'), sentence: '' };
  if (!c.analysed) return { message: `${published} ${t('feed.statsZeroAnalysedTail')}`, sentence: '' };
  if (!c.relevant) return { message: `${published} ${analysed} ${t('feed.statsZeroRelevantTail')}`, sentence: '' };
  return { message: '', sentence };
}

/** The stories the pill offers; 0 hides it. */
export const pillCount = (page: Pick<FeedPage, 'held'> | null, refreshing: boolean): number => (refreshing || !page ? 0 : page.held);

/** Mera's first work, big, above whatever stands there: never again once a read has finished, nor over a problem. */
export const firstWork = (page: Pick<FeedPage, 'picks' | 'rows' | 'progress' | 'bar'>, lastRunAt: string | null): boolean =>
  !lastRunAt && !page.picks && page.bar.line !== 'news' && page.bar.line !== 'ai' && (!!page.progress || !page.rows.length);

const SEEN_MS = 1500;
/** What was on screen long enough. `left`: such cards that are off it again. */
export const seenLongEnough = (since: number, now: number): boolean => now - since >= SEEN_MS;
export const seenIds = (pending: ReadonlyMap<string, number>, left: ReadonlySet<string>, now: number): string[] =>
  [...left, ...[...pending].flatMap(([id, since]) => (seenLongEnough(since, now) ? [id] : []))].slice(0, 40);

export interface Leaver {
  row: FeedRow & { kind: 'card' };
  /** Where it stood. */
  at: number;
}
/** Unread cards on screen that are gone from the new rows: Mera read them and left them out. */
export function leavers(before: FeedRow[], now: FeedRow[], onScreen: ReadonlySet<string>): Leaver[] {
  const kept = new Set(now.map((r) => (r.kind === 'card' ? r.key : '')));
  return before.flatMap((row, at) => (row.kind === 'card' && row.article.level === null && onScreen.has(row.key) && !kept.has(row.key) ? [{ row, at }] : []));
}

export function withLeavers(rows: FeedRow[], gone: Leaver[]): FeedRow[] {
  const all = [...rows];
  for (const { row, at } of gone) if (!all.some((r) => r.kind === 'card' && r.key === row.key)) all.splice(at, 0, row);
  return all;
}

/** The article the pane beside shows unasked: the one it showed while that is still listed, else the first. */
export function previewId(before: string | null, rows: FeedRow[]): string | null {
  const ids = rows.flatMap((r) => (r.kind === 'card' ? [r.article.id] : []));
  return before && ids.includes(before) ? before : (ids[0] ?? null);
}

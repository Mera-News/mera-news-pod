import type { FactCard } from 'mera-news-pod/plugin-api';
import type { StateGlyphKind } from '@/components/glyphs/state-glyph';
import { age } from '@/lib/format';
import { t } from '@/lib/i18n';

export const LEVELS = ['high', 'medium', 'low'] as const;

/** A day the pod keeps (YYYY-MM-DD) in words. Read as the reader's own day, never as UTC. */
export function dayWords(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(y !== new Date().getFullYear() && { year: 'numeric' }) });
}

export function dayFromToday(days: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A time inside a sentence: "Newest just now". */
const inLine = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);

/** What the fact is at work on, and its drawing. */
export function workLine(kind: NonNullable<FactCard['work']>['kind']): { words: string; glyph: StateGlyphKind } {
  if (kind === 'finding') return { words: t('chatTopics.finding'), glyph: 'list' };
  if (kind === 'fetching') return { words: t('onboarding.v2.news.fetching'), glyph: 'tray' };
  if (kind === 'reading') return { words: t('onboarding.v2.news.reading'), glyph: 'sheet' };
  return { words: t('feed.noteState.writing'), glyph: 'pen' };
}

export interface CardLines {
  /** The second line: words with their drawing, or else the chips. */
  words: string | null;
  glyph: StateGlyphKind | null;
  chips: { level: (typeof LEVELS)[number]; text: string }[];
  /** The third line; it wraps between these, never inside one. The work's words carry its drawing. */
  third: { text: string; glyph?: StateGlyphKind }[];
  retry: boolean;
}

export function cardLines(card: FactCard): CardLines {
  const lines: CardLines = { words: null, glyph: null, chips: [], third: [], retry: false };
  const starts = card.startsAt && t('you.fact.starts.on', { date: dayWords(card.startsAt) });
  if (starts) return { ...lines, third: [{ text: starts }] };
  const { step, stats, work } = card;
  if (step) {
    if (step === 'finding') return { ...lines, ...workLine('finding') };
    if (step === 'fetching') return { ...lines, ...workLine('fetching') };
    const words = { failed: 'chatTopics.failed', unloaded: 'publicationPage.newsLoadError', empty: 'facts.page.impactfulEmpty', noTopics: 'web.profile.noTopics' }[step];
    return { ...lines, words: t(words), retry: step === 'failed' };
  }
  const say = (text: string, glyph?: StateGlyphKind) => void lines.third.push({ text, glyph });
  const unread = stats?.unread ?? 0;
  lines.chips = LEVELS.flatMap((level) => (stats?.[level] ? [{ level, text: t(`factCard.${level}`, { n: stats[level] }) }] : []));
  // Stories are there, none has its level yet and the pod is at work on them.
  const noneScored = unread > 0 && !lines.chips.length && !!work;
  if (!unread) lines.words = t('factCard.nothingNew');
  else if (noneScored) Object.assign(lines, workLine(work.kind));
  if (unread) say(t('factCard.unread', { n: unread }));
  if (!unread) {
    if (stats?.lastNewAt) say(t('factCard.lastNew', { time: inLine(age(stats.lastNewAt)) }));
  } else if (work) {
    const at = workLine(work.kind);
    if (!noneScored) say(at.words, at.glyph);
  } else if (!card.endsAt && stats?.newestAt) say(t('factCard.newest', { time: inLine(age(stats.newestAt)) }));
  if (card.level === 'high') say(t('factCard.highOnly'));
  else if (card.level === 'medium') say(t('factCard.mediumUp'));
  else if (card.topics > 0) say(t('you.profile.topicCount', { count: card.topics }));
  if (card.endsAt) say(t('factCard.ends', { date: dayWords(card.endsAt) }));
  return lines;
}

/**
 * With no facts and room beside the list, the step to add one opens by itself. It then stays through the
 * save it makes, until it is closed or a fact or another page takes its place.
 */
export const stepStays = (was: boolean, taken: boolean, empty: boolean) => !taken && (was || empty);

/** Seven facts or more show five and a row for the rest. */
export function folded<T>(cards: T[], opened: boolean): { shown: T[]; more: number } {
  const shown = opened || cards.length < 7 ? cards : cards.slice(0, 5);
  return { shown, more: cards.length - shown.length };
}

export type DayChoice = 'current' | 'now' | 'weekBefore' | 'never' | 'week' | 'month' | 'quarter' | 'pick';

export const startChoices = (startsAt: string | null, weekBefore: string | null, endsAt: string | null = null): DayChoice[] => [
  ...(startsAt ? (['current'] as const) : []),
  'now',
  // A fact never starts after it ends.
  ...(weekBefore && weekBefore !== startsAt && (!endsAt || weekBefore <= endsAt) ? (['weekBefore'] as const) : []),
  'pick',
];

export const endChoices = (endsAt: string | null): DayChoice[] =>
  endsAt ? ['current', 'week', 'month', 'quarter', 'pick', 'never'] : ['never', 'week', 'month', 'quarter', 'pick'];

/** The day a choice saves; null takes the day away. `current` and `pick` save nothing by themselves. */
export function dayOfChoice(choice: DayChoice, weekBefore: string | null, now = new Date()): string | null {
  if (choice === 'week') return dayFromToday(7, now);
  if (choice === 'month') return dayFromToday(30, now);
  if (choice === 'quarter') return dayFromToday(91, now);
  return choice === 'weekBefore' ? weekBefore : null;
}

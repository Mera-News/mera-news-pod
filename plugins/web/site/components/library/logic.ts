// The Library's rules, with nothing drawn: what shows for given figures, what a note or an offer opens,
// and the few sums a picture of rows needs.
import type { ActivityFigures, Note, Offer } from '@/lib/api';
import { t } from '@/lib/i18n';

export type CardId = ActivityFigures['cards'][number];
export type Detail = 'history' | 'places' | 'languages' | 'opened' | 'fresh';

/** The page each card opens. Right now has none: its rows open Saved and Stories. */
export const CARD_VIEW: Partial<Record<CardId, Detail>> = { top: 'history', publications: 'places', languages: 'languages', days: 'opened', opened: 'opened', fresh: 'fresh' };
const DETAILS: readonly string[] = ['history', 'places', 'languages', 'opened', 'fresh'];

/** Most opened leads; without it a plain History row stands in its place. */
export function activityPage(f: Pick<ActivityFigures, 'cards'>) {
  const cards: CardId[] = f.cards.includes('top') ? ['top', ...f.cards.filter((c) => c !== 'top')] : f.cards;
  return { cards, empty: !cards.length, historyRow: cards.length > 0 && !cards.includes('top') };
}

/** The named page, else History unasked when there is a pane for it. Nothing counted: none. */
export function detailShown(view: string | null, f: Pick<ActivityFigures, 'cards'> | null, panes: number): { view: Detail; preview: boolean } | null {
  if (!f?.cards.length) return null;
  if (view && DETAILS.includes(view)) return { view: view as Detail, preview: false };
  return panes > 1 ? { view: 'history', preview: true } : null;
}

export type NoteOpens = { kind: 'chat'; label: string } | { kind: 'article'; label: string; id: string } | { kind: 'ended' } | { kind: 'plan' };

/** The action under a note's text. `label` is a key. */
export function noteOpens({ type, opens }: Pick<Note, 'type' | 'opens'>): NoteOpens | null {
  if (!opens) return null;
  if ('article' in opens) return { kind: 'article', label: 'articleDetail.readArticle', id: opens.article };
  if ('ended' in opens) return { kind: 'ended' };
  if ('plan' in opens) return { kind: 'plan' };
  const label = type === 'fact_removed' ? 'notifications.factRemovedAction' : type === 'calibration' ? 'calibration.recalibrateChip' : 'web.library.askMera';
  return { kind: 'chat', label };
}

const NOTE_ICONS: Record<string, string> = {
  calibration: 'settings',
  optimisation_plan: 'auto-awesome',
  fact_removed: 'delete-outline',
  facts_ended: 'schedule',
  feedback_request: 'help-outline',
  app_updated: 'star-border',
};
export const noteIcon = (type: string) => NOTE_ICONS[type] ?? 'notifications-none';

const OFFERS: Record<Offer['kind'], [title: string, effect: string]> = {
  duplicate: ['hygiene.titleDuplicate', 'hygiene.mergeNote'],
  broad: ['hygiene.titleTooBroad', 'hygiene.effectTooBroad'],
  staleTopic: ['hygiene.titleStaleTopic', 'hygiene.effectStaleTopic'],
  staleFact: ['hygiene.titleStaleFact', 'hygiene.effectStaleFact'],
  incoherent: ['hygiene.titleIncoherentTopics', 'hygiene.effectIncoherentTopics'],
  places: ['hygiene.titleLocationConflict', 'hygiene.effectLocationConflict'],
  followInstead: ['hygiene.titleFollowInstead', 'hygiene.effectFollowInstead'],
};

/** A suggestion's words, and the question asked first when a yes cannot be undone or moves a topic. */
export function offerCopy({ kind, takesFact, summary }: Offer) {
  const [title, effect] = OFFERS[kind];
  const vars = { topic: summary.vars?.topic ?? '', fact: summary.vars?.fact ?? '' };
  const merge = kind === 'duplicate';
  const follow = kind === 'followInstead';
  return {
    title: t(title),
    effect: t(effect),
    yes: t(merge ? 'hygiene.merge' : follow ? 'trackedStories.follow' : 'hygiene.accept'),
    no: t(merge ? 'hygiene.keepBoth' : follow ? 'hygiene.keepFact' : 'hygiene.reject'),
    confirm: merge
      ? { title: t(title), body: t(effect), confirm: t('hygiene.merge'), danger: true }
      : follow
        ? { title: t(title), body: t(takesFact ? 'hygiene.followInsteadFactGoes' : 'hygiene.followInsteadTopicMoves', vars), confirm: t('trackedStories.follow'), danger: takesFact }
        : undefined,
  };
}

/** The notes that were unread when first drawn here: the page marks them read at once, the look stays. */
export function unreadNow(before: string[], notes: Pick<Note, 'id' | 'unread'>[]): string[] {
  const more = notes.filter((n) => n.unread && !before.includes(n.id)).map((n) => n.id);
  return more.length ? [...before, ...more] : before;
}

/** Thirty days as a week grid from Monday. `weekday` 0 is Sunday; `level` 0 (none) to 4. */
export function calendar(days: ActivityFigures['days']) {
  const peak = Math.max(0, ...days.map((d) => d.count));
  return {
    lead: days.length ? (days[0]!.weekday + 6) % 7 : 0,
    cells: days.map((d) => ({ ...d, level: d.count ? Math.ceil((d.count / peak) * 4) : 0 })),
  };
}

/** `filtered`: what is listed is not all there is, so "all" would say too much. */
export function exportIds(listed: string[], ticked: ReadonlySet<string>, filtered = false): string[] | 'all' {
  const ids = listed.filter((id) => ticked.has(id));
  return !filtered && ids.length === listed.length ? 'all' : ids;
}

/** What the app shares as text: the heading, the lines, then where it was counted. */
export const shareText = (heading: string, lines: string[]) =>
  [heading, lines.join('\n'), `${t('articleDetail.shareVia', { downloadUrl: 'https://mera.news' })}\n${t('shareStats.card.privacyMine')}`].join('\n\n');

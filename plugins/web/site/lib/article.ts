import type { IconName } from '@/components/ui/icon';
import type { ArticleView, FeedbackAnswer, FeedbackHandoff, FeedbackLevel, FeedbackRow, PickArticle, PickLevel, SavedList, Words } from './api';
import { age, shortLanguageName } from './format';
import { say, t } from './i18n';

// What an article card, its menu and the article page say: the app's rules, with nothing drawn.

export const isPick = (a: ArticleView | PickArticle): a is PickArticle => 'note' in a;
export const headline = (a: ArticleView) => a.titleEn || a.title || t('feed.newsCluster');

/** `rule` is the reason box's 2 px line; `chip` the level word's ink. */
export const LEVELS: Record<PickLevel, { word: string; spoken: string; rule: string; chip: string }> = {
  emergency: { word: 'relevance.emergency', spoken: 'relevance.a11yEmergency', rule: 'border-mark', chip: 'rounded-sm bg-mark px-1.5 text-white' },
  high: { word: 'relevance.high', spoken: 'relevance.a11yHigh', rule: 'border-mark', chip: 'text-ink' },
  medium: { word: 'relevance.medium', spoken: 'relevance.a11yMedium', rule: 'border-warning', chip: 'text-ink-2' },
  low: { word: 'relevance.low', spoken: 'relevance.a11yLow', rule: 'border-line', chip: 'text-ink-3' },
};

export interface NoteShown {
  /** False: one quiet line, no reason box. */
  box: boolean;
  icon: IconName | null;
  glyph: 'pen' | 'sheet' | null;
  caption: string | null;
  body: string;
}

const NOTE_ICON = { paused: 'pause-circle-outline', off: 'toggle-off', failed: 'error-outline', discarded: 'filter-alt' } as const;

export function noteView({ state, text, facts }: PickArticle['note']): NoteShown {
  if (state === 'notRead') return { box: false, icon: null, glyph: null, caption: null, body: t('feed.notRead.line') };
  if (state === 'reading') return { box: false, icon: null, glyph: 'sheet', caption: null, body: t('onboarding.v2.news.reading') };
  if (state === 'reason') return { box: true, icon: 'auto-awesome', glyph: null, caption: t('aiDisclosure.short'), body: text ?? '' };
  const body = facts.join(' · ');
  // A followed story's article that no fact matched was never judged, so nothing discarded it.
  if (state === 'discarded' && !body) return { box: false, icon: null, glyph: null, caption: null, body: '' };
  if (state === 'writing') return { box: true, icon: null, glyph: 'pen', caption: t('feed.noteState.writing'), body };
  return { box: true, icon: NOTE_ICON[state], glyph: null, caption: t(`feed.noteState.${state}`), body };
}

/** The card's one name for a screen reader, in the order it is read. `note`: the card shows its note. */
export function spokenLabel(a: ArticleView | PickArticle, shown: { note?: boolean; moreReports?: number | null; badge?: 'new'; label?: string } = {}): string {
  const pick = isPick(a) ? a : null;
  const note = shown.note && pick ? noteView(pick.note) : null;
  return [
    headline(a),
    a.publisher,
    age(a.publishedAt),
    shown.badge && t('feed.newBadge'),
    pick?.level && t(LEVELS[pick.level].spoken),
    a.place,
    a.lang !== 'und' && shortLanguageName(a.lang),
    note?.caption,
    note?.body,
    shown.moreReports ? t('feed.moreReports', { count: shown.moreReports }) : null,
    shown.label,
  ]
    .filter(Boolean)
    .join(', ');
}

export type MenuRowId = 'feedback' | 'save' | 'share' | 'archive' | 'follow' | 'source' | 'support';
export interface MenuRow {
  id: MenuRowId;
  icon: IconName;
  label: string;
  hint?: string;
  /** Opens another level of the same menu. */
  opens?: boolean;
}

/** Where the bookmark can move this article: never back to where it is. */
export function archiveMove(saved: SavedList | null): { list: SavedList; icon: IconName; label: string; done: string } {
  if (saved === 'archive') return { list: 'later', icon: 'unarchive', label: t('savedSuggestions.moveToReadLater'), done: t('savedSuggestions.movedToReadLater') };
  if (saved === 'later') return { list: 'archive', icon: 'archive', label: t('savedSuggestions.moveToArchive'), done: t('savedSuggestions.movedToArchive') };
  return { list: 'archive', icon: 'archive', label: t('savedSuggestions.archiveAction'), done: t('savedSuggestions.archivedToastMessage') };
}

/** The ••• menu's first level. `compact`: the card has no row of buttons, so the menu carries feedback, save and share. */
export function menuRows(a: Pick<ArticleView, 'saved' | 'url' | 'publisher' | 'publisherId' | 'feedback' | 'storyId'>, compact: boolean): MenuRow[] {
  const move = archiveMove(a.saved);
  const own: (MenuRow | false)[] = compact
    ? [
        { id: 'feedback', icon: a.feedback ? 'feedback' : 'chat-bubble-outline', label: t('feedbackTree.menu.title'), opens: true },
        { id: 'save', icon: a.saved ? 'bookmark' : 'bookmark-border', label: t(a.saved ? 'savedSuggestions.removeAction' : 'savedSuggestions.saveAction') },
        !!secureUrl(a.url) && { id: 'share', icon: 'ios-share', label: t('articleDetail.share') },
      ]
    : [];
  const rest: (MenuRow | false)[] = [
    { id: 'archive', icon: move.icon, label: move.label },
    { id: 'follow', icon: 'track-changes', label: t(a.storyId ? 'articleMenu.following' : 'feedbackTree.followStory'), opens: !!a.storyId },
    !!(a.publisher || a.publisherId) && {
      id: 'source',
      icon: 'article',
      label: a.publisher || t('articleMenu.aboutSource'),
      hint: a.publisher ? t('articleMenu.sourceSub', { source: a.publisher }) : undefined,
      opens: true,
    },
    { id: 'support', icon: 'help-outline', label: t('articleMenu.support'), hint: t('web.article.supportHint'), opens: true },
  ];
  return [...own, ...rest].filter((r) => r !== false);
}

export const secureUrl = (url: string | null) => (url && /^https:\/\//i.test(url) ? url : null);

/** Tells the publisher the visit came from Mera News, as the app does; a source the link already names stays. */
export function appendReferrer(url: string, medium: 'referral' | 'share' = 'referral'): string {
  if (/[?&]utm_source=/i.test(url)) return url;
  const [base, ...hash] = url.split('#');
  return `${base}${base!.includes('?') ? '&' : '?'}utm_source=mera.news&utm_medium=${medium}${hash.length ? `#${hash.join('#')}` : ''}`;
}

export const shareMessage = (a: ArticleView) =>
  [headline(a), secureUrl(a.url) && appendReferrer(a.url!, 'share'), t('articleDetail.shareVia', { downloadUrl: 'https://mera.news' })].filter(Boolean).join('\n\n');

/** The answer to show on a feedback row: its own, or one given in a level it opens. The newest wins. */
export function answerFor(row: FeedbackRow, answers: { leaf: string; said: Words }[]): Words | null {
  const leaves = (r: FeedbackRow): string[] => [...(r.leaf ? [r.leaf] : []), ...(r.opens?.rows.flatMap(leaves) ?? [])];
  const under = new Set(leaves(row));
  // Every suggested place gives the same leaf: only the one that was picked shows it.
  const mine = (said: Words) => !!row.opens || row.leaf !== 'wrong_place' || say(said) === say(row.label);
  return [...answers].reverse().find((a) => under.has(a.leaf) && mine(a.said))?.said ?? null;
}

/** What "Tell Mera" takes along: each answer beside the first level's row it was given under, and the screen left. */
export function feedbackHandoff(root: FeedbackLevel, answers: FeedbackAnswer[], screen: string, fact: string | null): FeedbackHandoff {
  return {
    answers: answers.map((a) => ({ cause: a.cause, question: say(root.rows.find((r) => answerFor(r, [a]))?.label ?? a.said), answer: say(a.said) })),
    screen,
    ...(fact ? { fact } : {}),
  };
}

/** The one toast when "What's wrong with this story?" closes. */
export function feedbackToast({ changed, mistakes }: { changed: number; mistakes: number }): string {
  const changes = t('feedbackTree.menu.toastChanges', { count: changed });
  if (changed && mistakes) return t('feedbackTree.menu.toastBoth', { changes, mistakes: t('feedbackTree.menu.toastMistakeCount', { count: mistakes }) });
  if (changed) return changes;
  return mistakes ? t('feedbackTree.menu.toastMistakes', { count: mistakes }) : t('feedbackTree.menu.toastSaved');
}

/** The related list: the article the reader came from, then the card's other reports, then the server's; each once, never itself. */
export function relatedRows(others: ArticleView[], found: ArticleView[], self: string, from: string | null): ArticleView[] {
  const seen = new Set([self]);
  const rows = [...others, ...found].filter((a) => !seen.has(a.id) && seen.add(a.id));
  return [...rows.filter((a) => a.id === from), ...rows.filter((a) => a.id !== from)];
}

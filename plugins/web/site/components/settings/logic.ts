// What Settings decides, with no drawing: the status card, what the address shows, and a few words.
import { clock } from '@/components/news-server/screen-words';
import type { StatusReply } from '@/lib/api';
import { t } from '@/lib/i18n';

export type CardAction = 'pause' | 'resume' | 'read' | 'addAi' | 'retry';

export interface StatusCardView {
  line: string;
  actions: CardAction[];
  /** The screen the line itself opens. */
  page: string | null;
  problems: { code: string; text: string; page: string | null }[];
}

/** The screen that fixes a problem the person can fix. */
const FIXED_ON: Record<string, string> = { data_key_refused: 'server', read_failing: 'server', ai_key_refused: 'ai' };

function readingLine(s: StatusReply): Pick<StatusCardView, 'line' | 'actions' | 'page'> {
  const k = 'web.settings.status';
  // Without an AI service nothing is read by itself, so "paused" would mislead.
  if (!s.ai) return s.agent ? { line: t(`${k}.agent`), actions: [], page: 'apps' } : { line: t(`${k}.noAi`), actions: ['addAi'], page: null };
  if (s.reading !== 'on') return { line: t(`${k}.paused`), actions: ['resume'], page: null };
  if (s.readingNow) return { line: t(`${k}.reading`), actions: ['pause'], page: null };
  const last = s.lastRunAt && clock(s.lastRunAt);
  const next = s.nextReadAt && clock(s.nextReadAt);
  const line = last && next ? t(`${k}.lastNext`, { last, next }) : last ? t(`${k}.last`, { last }) : next ? t(`${k}.next`, { next }) : t(`${k}.notYet`);
  return { line, actions: ['read', 'pause'], page: null };
}

/** The top card: one line for how the reading is, then one per problem. null while the status is still on its way. */
export function statusCard(status: StatusReply | null, offline: boolean): StatusCardView | null {
  if (offline) return { line: t('web.settings.status.offline'), actions: ['retry'], page: null, problems: [] };
  if (!status) return null;
  const problems = status.problems
    // What is meant for the AI app is not for this page, and no AI service is the line above.
    .filter((p) => p.who === 'person' && p.code !== 'no_ai_service')
    .map((p) => ({ code: p.code, text: p.fix, page: FIXED_ON[p.code] ?? null }));
  return { ...readingLine(status), problems };
}

const PAGES = ['display', 'notifications', 'source', 'server', 'ai', 'apps', 'reading', 'data', 'startup', 'update', 'remove', 'guides'] as const;
export type SettingsPage = (typeof PAGES)[number];

export interface Place {
  /** The screen in the second pane; null on one pane with nothing picked. */
  screen: SettingsPage | null;
  /** The row marked as open. */
  row: SettingsPage | null;
  detail: 'publications' | 'tables' | 'guide' | null;
  /** The deepest level the address names, for `Panes`. */
  depth: number;
}

export function placeOf(get: (key: string) => string | null, panes: number, ownNews: boolean): Place {
  const page = PAGES.find((p) => p === get('page')) ?? null;
  const screen = page ?? (panes > 1 ? 'display' : null);
  const view = get('view');
  const detail =
    screen === 'server' && ownNews ? 'publications' : screen === 'data' && view === 'tables' ? 'tables' : screen === 'guides' && get('guide') ? 'guide' : null;
  // The publications stand beside their screen unasked: with fewer panes only the address opens them.
  const named = detail && (detail !== 'publications' || view === 'publications');
  const row = screen === 'source' ? 'server' : screen === 'update' || screen === 'remove' ? 'startup' : screen;
  return { screen, row, detail, depth: !page ? 0 : named ? 2 : 1 };
}

const INTERVALS = [15, 30, 60, 180, 1440];

/** "Every": the offered intervals, and the stored one when it is none of them. */
export function intervalChoices(stored: number): { value: number; label: string }[] {
  const k = 'web.settings.reading';
  return [...new Set([...INTERVALS, stored])]
    .sort((a, b) => a - b)
    .map((m) => ({ value: m, label: m === 1440 ? t(`${k}.day`) : m % 60 === 0 ? t(`${k}.hours`, { count: m / 60 }) : t(`${k}.minutes`, { count: m }) }));
}

/** An AI service on this computer: what is written to Mera goes nowhere else. */
export const localHost = (host: string): boolean => /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host);

/** Whether the service at `host` can be asked for its models: one on this computer needs no key. */
export const canListModels = (host: string, key: string, isCurrent: boolean, localProvider: boolean): boolean =>
  !!host && (!!key.trim() || isCurrent || localProvider || localHost(host));

const ISSUES = 'https://github.com/Mera-News/mera-news-pod/issues/new';

/** A new issue with the version and the problem codes, and nothing a person wrote. */
export const reportUrl = (version: string | null, problems: StatusReply['problems']): string =>
  `${ISSUES}?${new URLSearchParams({ body: `Version: ${version ?? 'unknown'}\nProblems: ${problems.map((p) => p.code).join(', ') || 'none'}\n\n` })}`;

const NAMED = new Set([
  'article_suggestions', 'article_suggestion_facts', 'article_feedback', 'declined_topics', 'fact_checks', 'facts', 'locations', 'notifications', 'persona_change_log',
  'persona_summary_strings', 'persona_suppressions', 'publication_preferences', 'publication_visits', 'saved_article_suggestions', 'story_impressions', 'tracked_stories',
  'user_publication_subscriptions',
]);

/** A stored table's name as a person reads it. */
export function tableName(key: string): string {
  if (NAMED.has(key)) return t(`web.settings.tables.${key}`);
  const words = key.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

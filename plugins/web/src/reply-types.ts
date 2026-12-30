// The website's routes as types: what each one answers and what each write takes. Types only, so the
// pages import the same file the server and the test samples use.
//
// The one rule for arguments: a body, or a query, carries the named arguments of the service call,
// flat. A list of ids or a private text is always in a body.
import type {
  ActivityFigures, AiProvider, ArticleReply, ArticleSurface, ArticleView, ChatAction, ChatMessageView, ChatPage, ChatView, CountryRow, DataView, ExploreAdd, ExploreList,
  ExploreTabs, ExportFile, ExportRequest, FactCard, FactEdit, FactPage, FactReading, FeedbackAnswer, FeedbackHandoff, FeedbackView, FeedCounts, FeedPage, FeedSort, FollowedStoryView, FoundPlaces, FoundPublications, Note, NotifyChange,
  NewsSourceChange, NewsSourceView, NotifyView, Offer, Page, PickArticle, PodStatus, Prefs, ProfileChange, PublicationChoice, PublicationPage, PublicationRef, PublicationRow, RelatedPage, SavedGroupBy, SavedList, SavedPage, SetupState,
  SetupStep, Side, SourceCheck, StoryIdea, StoryKeepFor, StoryPage, TableRow, TuneUp, Undo, Visit, Words, OnboardingGroup,
} from 'mera-news-pod/plugin-api';
import type { NewsServerView } from './app-home';

type Ok = { ok: true };
type Saved = { set: true };

/** What answers and picks the news: an AI service, only a connected AI app, or neither. */
export type AiCase = 'ai' | 'agent' | 'none';

export type FirstRunStep = 'welcome' | 'source' | 'starters' | 'ai' | 'login' | 'setup' | 'done';

export interface StatusReply extends Omit<PodStatus, 'setup'> {
  /** An AI app is connected, also when there is an AI service. */
  agent: boolean;
  /** Mera News's own version, null when it was not installed with the one command. */
  version: string | null;
  firstRun: { step: FirstRunStep; setup: { done: boolean; step: SetupStep } };
}

/** One line of the change stream: ask your own route again. An empty line every 15 s says it is alive. */
export interface ChangeLine {
  changed: number;
}

/** A write that applies at the next start: `now` when Mera News restarts by itself. */
export interface RestartReply {
  set: true;
  restart: 'now' | 'manual';
}

/** Every refused request, with status 400. */
export interface ErrorReply {
  error: string;
  message: string;
  next: string;
}

/** The news server's download and program, as its launcher reports them. */
export type { NewsServerView } from './app-home';

/** One feed of the reader's own news server. */
export interface FeedView {
  id: string;
  url: string;
  name: string | null;
  publisherId: string | null;
  countryCode: string | null;
  languageCode: string | null;
  status: string;
  reason: string | null;
  lastSuccessAt: string | null;
  lastFetchAt: string | null;
  articles: number;
}
export interface SourcesReply {
  feeds: FeedView[];
  status: {
    articles: number;
    lastIngestAt: string | null;
    fetching: boolean;
    feeds: { total: number; ok: number; failed: number; notFetched: number };
    ingest: { startedAt: string; feedsTotal: number; feedsDone: number; articlesNew: number } | null;
    model: { id: string; state: string; doneBytes: number | null; totalBytes: number | null; message: string | null };
    problems: { code: string; message: string }[];
  };
}

/**
 * The publications a news server on this computer can fetch, best known first inside each country.
 * `id` null and no rows: there is no list here.
 */
export interface PublicationList {
  id: string | null;
  rows: PublicationRow3[];
}
export type PublicationRow3 = [name: string, alpha3: string, language: string, url: string, site: string, section?: string];

/** What is wrong with the news server or its news. The site has the words. */
export type ProblemCode =
  | 'stopped' | 'missing' | 'model' | 'offline' | 'all_failed' | 'key' | 'limit' | 'unreachable' | 'getting_ready' | 'too_old'
  | 'late' | 'stale' | 'not_read' | 'disk_low' | 'disk_grows' | 'too_long' | 'many_failed' | 'some_failed' | 'update';

export interface NewsHealth {
  kind: 'mera' | 'own' | 'other';
  host: string;
  /** How often the news server on this computer fetches; null when only asked, and for any other server. */
  everyMinutes: number | null;
  /** Worst first. `stops`: no new news arrives because of it. */
  problems: { code: ProblemCode; stops: boolean; vars: Record<string, string | number> }[];
  /** Mera News reading from the news server. null without an AI service: nothing is read by itself. */
  read: { lastAt: string | null; nextAt: string | null; now: boolean; paused: boolean } | null;
  /** The news server on this computer; null for any other. */
  own: null | {
    lastFetch: { endedAt: string; /** null when the fetch was cut short */ seconds: number | null } | null;
    /** null while it fetches by itself: within one interval. */
    nextFetchAt: string | null;
    newsBytes: number;
    growsPerDay: number | null;
    freeBytes: number | null;
    /** New articles in each of the last 24 hours, oldest first. */
    day: { from: string; articles: number }[] | null;
    new24h: number | null;
  };
  /** The last check of a news server elsewhere; null until one was made. */
  check: SourceCheck | null;
}

export interface AiDetectReply {
  machine: { memoryGb: number; freeDiskGb: number | null; canRunLocal: boolean; platform: string; arch: string };
  local: { id: string; name: string; running: boolean; models: string[] }[];
}

export interface KeepRunningReply {
  available: string;
  on: boolean;
  /** This is the one-command install. */
  app?: true;
  broken?: boolean;
  node?: { path: string; version: string } | null;
  /** The version found, too old to use. */
  oldNode?: string | null;
  minNode?: string;
  install?: string | null;
  download?: string;
  copiesKey?: boolean;
  log?: string;
}

type TopicsReply = { status: 'pending' | 'done' | 'error'; topics: { id: string; text: string }[] };

/** What each GET answers. */
export interface Reads {
  '/api/status/': StatusReply;
  '/api/nav/': { feed: boolean; stories: boolean; library: boolean };
  '/api/feed/counts/': FeedCounts;
  '/api/article/': ArticleReply;
  '/api/article/visits/': { publication: string; count: number };
  '/api/article/related/': RelatedPage;
  '/api/feedback/': FeedbackView;
  '/api/facts/': { facts: FactCard[] };
  '/api/fact/': FactPage;
  '/api/fact/topic/': { topic: string; articles: PickArticle[] };
  '/api/onboarding/topics/': TopicsReply;
  '/api/changes/': { changes: ProfileChange[] };
  '/api/explore/': ExploreTabs;
  '/api/countries/': { yours: { code: string; name: string; flag?: string }[]; all: { code: string; name: string; flag?: string }[] };
  '/api/publication/': PublicationPage;
  '/api/publication/articles/': Page<ArticleView> & { sortable: boolean };
  '/api/publication/history/': { visits: Visit[] };
  '/api/publications/': { publications: PublicationRow[]; countries: CountryRow[] };
  '/api/followed/': { stories: FollowedStoryView[] };
  '/api/followed/story/': StoryPage;
  '/api/followed/ideas/': { rows: StoryIdea[] };
  /** One group per answer with its first headlines: the Follow step shows the one of its new story. */
  '/api/onboarding/news/': { groups: OnboardingGroup[] };
  '/api/followed/trending/': { rows: StoryIdea[]; settled: boolean };
  '/api/library/': SavedPage;
  '/api/activity/': ActivityFigures;
  '/api/activity/opened/': { visits: Visit[] };
  '/api/inbox/': { offers: Offer[]; notes: Note[] };
  '/api/inbox/plan/': TuneUp | null;
  '/api/setup/': SetupState;
  '/api/prefs/': Prefs;
  '/api/notify/': NotifyView;
  '/api/data/': DataView;
  '/api/data/table/': Page<TableRow>;
  '/api/chat/': ChatView;
  '/api/digest/': { times: string[]; everyMinutes: number | null; assistant: boolean };
  '/api/ai/providers/': { providers: (Omit<AiProvider, 'chatModel' | 'relevanceModel' | 'setupUrl' | 'local'> & { chatModel: string | null; relevanceModel: string | null; setupUrl: string | null; local: true | null })[] };
  '/api/ai/detect/': AiDetectReply;
  '/api/agent/': { command: string | null; args: string[]; platform: string; mcpUrl: string | null; mcpb: string };
  '/api/agent/apps/': { apps: string[] };
  '/api/keep-running/': KeepRunningReply;
  '/api/update/': { supervised: boolean; version: string | null; latest: string | null; failed: string | null };
  '/api/news-source/': NewsSourceView & { supervised: boolean; /** The news server's program is on this computer. */ ownSources: boolean };
  '/api/news-health/': NewsHealth;
  '/api/news-server/': ({ supervised: true } & NewsServerView) | { supervised: false };
  '/api/sources/': SourcesReply;
  '/api/sources/list/': PublicationList;
}

/** What each GET takes in its address. A route that is not here takes nothing. */
export interface Queries {
  '/api/nav/': { since?: string /* ms */ };
  '/api/article/': { id: string };
  '/api/article/visits/': { id: string };
  '/api/article/related/': { id: string; sort: string; after?: string; from?: string };
  '/api/feedback/': { id: string };
  '/api/fact/': { id: string; sort: 'priority' | 'newest' };
  '/api/fact/topic/': { id: string; topic: string };
  '/api/onboarding/topics/': { fact: string };
  '/api/publication/': { id: string } | { name: string; country?: string };
  '/api/publication/articles/': { id: string; sort: 'latest' | 'headlines'; after?: string };
  '/api/publication/history/': { id?: string; name: string; country?: string };
  '/api/followed/story/': { id: string };
  '/api/library/': { list: SavedList };
  '/api/activity/': { country?: string };
  '/api/activity/opened/': { day?: string; lang?: string };
  '/api/data/table/': { key: string; after?: string };
}

/** What each POST takes and answers. */
export interface Writes {
  '/api/undo/': [Undo, Ok];
  // Reads that carry private words, or lists of ids.
  '/api/feed/': [{ session: string | null; sort: FeedSort; deepest: string | null; onScreen: string[] /* max 40 */; limit: number /* 60 to 1200 */; reset?: true }, FeedPage];
  '/api/explore/list/': [{ id: string; sort: 'headlines' | 'latest'; after: string | null }, ExploreList];
  '/api/explore/find-place/': [{ text: string }, FoundPlaces];
  '/api/explore/find-publication/': [{ text: string }, FoundPublications];
  '/api/search/': [{ text: string; after: string | null }, Page<ArticleView>];
  '/api/publications/find/': [{ text: string }, { countries: CountryRow[]; publications: PublicationRow[] }];
  '/api/publications/country/': [{ alpha3: string; after: string | null }, Page<PublicationRow>];
  '/api/fact/read/': [{ text: string }, FactReading];
  '/api/followed/options/': [{ text: string; headline?: true }, { options: (StoryIdea & { own?: true })[] }];
  '/api/library/export/': [ExportRequest, ExportFile];
  '/api/data/export/': [{ windowNote: string }, ExportFile];

  '/api/feed/seen/': [{ ids: string[] /* max 40 */ }, Ok];
  '/api/feed/refresh/': [Record<string, never>, { started: boolean }];
  '/api/article/opened/': [{ id: string; surface: ArticleSurface }, Ok];
  '/api/article/visited/': [{ id: string }, Ok];
  '/api/feedback/answer/': [{ id: string; leaf: string; path: string[]; value?: string }, Omit<FeedbackAnswer, 'leaf'>];
  '/api/feedback/close/': [{ id: string }, ({ changed: number; mistakes: number } & Undo) | null];

  '/api/facts/': [{ statement: string }, { result: 'added' | 'already' | 'retried' | 'conflict'; conflictsWith?: string; localCoverageWeaker?: true }];
  '/api/facts/remove/': [{ id: string }, { removed: boolean }];
  '/api/topics/': [{ factId: string; remove: string[] }, { saved: true; notRemoved: number }];
  '/api/fact/edit/': [{ id: string; change: FactEdit }, FactPage];
  '/api/fact/add/': [{ card: string; option: number; mode: 'replace-or-add' | 'keep-both'; startsAt?: string | null; endsAt?: string | null }, { outcome: 'added' | 'kept-both' | 'replaced'; factId: string; statement: string }];
  '/api/onboarding/topics/remove/': [{ topicId: string }, { removed: true }];
  '/api/onboarding/topics/undo/': [{ topicId: string }, { undone: boolean }];
  '/api/onboarding/topics/more/': [{ factId: string; skillId?: string }, { added: number }];
  '/api/onboarding/topics/retry/': [{ factId: string; skillId?: string }, { retrying: true }];
  '/api/changes/undo/': [{ id: string }, Ok];

  '/api/explore/add/': [ExploreAdd & { setup?: true }, ExploreTabs & { side: Side; open: number }];
  '/api/explore/remove/': [{ side: Side; id: string }, ExploreTabs & Undo];
  '/api/explore/order/': [{ side: Side; ids: string[] }, ExploreTabs];
  '/api/publications/set/': [PublicationRef & { choice: PublicationChoice }, { choice: PublicationChoice } & Undo];
  '/api/publications/keep/': [Undo, Ok];
  '/api/publications/not-yet/': [PublicationRef, Ok];
  '/api/publications/drop-country/': [{ alpha3: string }, Undo];

  '/api/followed/follow/': [{ text: string; label?: string; fromArticleId?: string }, { id: string; state: 'followed' | 'already'; hint: string }];
  '/api/followed/unfollow/': [{ id: string }, { removed: true }];
  '/api/followed/remove/': [{ id: string; articleId: string }, { removed: true }];
  '/api/followed/keep/': [{ id: string; keepFor: StoryKeepFor }, { keepFor: StoryKeepFor }];
  '/api/followed/seen/': [{ id?: string /* none: the Stories page was opened */ }, Ok];

  '/api/library/group/': [{ by: SavedGroupBy }, Ok];
  '/api/library/save/': [{ id: string; list: SavedList }, { saved: SavedList } & Undo];
  '/api/library/unsave/': [{ id: string }, Undo];
  '/api/inbox/read/': [Record<string, never>, Ok];
  '/api/inbox/remove/': [{ id: string }, Ok];
  '/api/inbox/answer/': [{ id: string; yes: boolean }, { done: boolean; held?: true; needsAi: boolean; followed: string | null }];
  '/api/inbox/add-back/': [{ id: string }, { done: boolean }];
  '/api/inbox/plan/': [{ leaveOut: string[]; answers: Record<string, number> } | { drop: true }, { applied: boolean } | Ok];

  '/api/first-run/': [{ step: FirstRunStep }, { step: FirstRunStep }];
  '/api/setup/go/': [{ step: SetupStep }, SetupState];
  '/api/setup/finish/': [Record<string, never>, { open: 'feed' | 'explore' }];
  '/api/prefs/': [Partial<Prefs>, Prefs];
  '/api/reading/': [{ paused?: boolean; everyMinutes?: number }, StatusReply];
  '/api/reading/now/': [Record<string, never>, { result: string }];
  '/api/notify/': [NotifyChange, RestartReply];
  '/api/data/clear/': [{ what: 'profile' | 'history' | 'feed' }, Ok];

  '/api/ai/': [{ baseUrl: string; model: string; relevanceModel?: string; apiKey?: string; reasons?: boolean }, Saved];
  '/api/ai/models/': [{ baseUrl: string; apiKey?: string }, { models: string[] }];
  '/api/ai/reasons/': [{ on: boolean }, Saved];
  '/api/ai/remove/': [Record<string, never>, Saved];
  '/api/digest/': [{ times: string[]; everyMinutes: number | null }, Reads['/api/digest/']];

  '/api/chat/open/': [{ page: ChatPage; subject?: string; note?: string } | { article: string; follow?: true; feedback?: FeedbackHandoff } | { followStory: true; draft?: string }, ChatView];
  '/api/chat/send/': [{ text: string }, { accepted: boolean; view: ChatView }];
  '/api/chat/stop/': [Record<string, never>, ChatView];
  '/api/chat/retry/': [Record<string, never>, ChatView];
  '/api/chat/new/': [Record<string, never>, ChatView];
  '/api/chat/older/': [{ before?: string }, { messages: ChatMessageView[]; more: boolean; cursor: string | null }];
  '/api/chat/act/': [ChatAction, ChatView];

  '/api/agent/connect/': [{ id: string }, { connected: true }];
  '/api/agent/token/': [Record<string, never>, { token: string }];
  '/api/keep-running/': [{ on: boolean }, KeepRunningReply];
  '/api/sign-out/': [Record<string, never>, { signedOut: true }];
  '/api/update/': [Record<string, never>, { updating: true }];
  '/api/remove/': [{ deleteData: boolean }, { removing: true }];
  '/api/news-source/': [Exclude<NewsSourceChange, { kind: 'own' }> | { kind: 'own' }, RestartReply & { check?: SourceCheck }];
  '/api/news-source/check/': [Record<string, never>, SourceCheck];
  '/api/news-source/forget/': [{ which: 'mera' | 'other' }, Ok];
  '/api/news-server/download/': [Record<string, never>, NewsServerView];
  '/api/news-server/cancel/': [Record<string, never>, NewsServerView];
  '/api/news-server/remove/': [{ deleteData: boolean }, NewsServerView];
  '/api/news-server/settings/': [{ everyMinutes: number | null /* 30 to 1440; null: only when asked */ }, NewsServerView];
  '/api/news-server/restart/': [Record<string, never>, NewsServerView];
  '/api/news-server/delete-old/': [{ days: 7 | 30 | 90 }, NewsServerView];
  '/api/sources/add/': [{ address: string; first?: true }, { feed: FeedView }];
  '/api/sources/change/': [{ list: string; add?: number[] /* rows of the list, max 500 */; remove?: string[] /* addresses, max 200 */ }, { added: number; removed: number }];
  '/api/sources/fetch/': [{ first?: true }, { queued: boolean; running: boolean }];
}

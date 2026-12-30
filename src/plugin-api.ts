// The contract between the pod and its plugins. A plugin imports these types only, never pod or
// client code: it gets everything it may touch through the context the pod hands it.

/** The newest contract version. The pod accepts a plugin that names this one or an older one it still speaks. */
export const POD_API = 2 as const;
/** Every contract version the pod speaks. A plugin that names another is refused at boot. */
export const POD_API_VERSIONS = [1, 2] as const;
export type PodApiVersion = (typeof POD_API_VERSIONS)[number];

// --- What a plugin reads and changes -------------------------------------------------------------

export type TopicsStatus = 'pending' | 'done' | 'error' | 'none';
export type TopicSource = 'generated' | 'added' | 'followed';
export type PickLevel = 'emergency' | 'high' | 'medium' | 'low';

export interface TopicView {
  id: string;
  text: string;
  /** -1 shows less of it, 1 shows more; it never hides a topic. */
  weight: number;
  source: TopicSource;
  /** False only for a topic of a fact that needs review, made after the person last reviewed it. */
  reviewed: boolean;
}

export interface FactView {
  id: string;
  statement: string;
  topicsStatus: TopicsStatus;
  /** ISO time the fact was saved. */
  addedAt: string;
  topics: TopicView[];
  /** True for a fact saved through `addFacts`: the person is shown its topics to keep or remove. */
  needsReview: boolean;
  /** ISO time the person last reviewed this fact's topics (`editTopics({ reviewed })`). */
  reviewedAt?: string;
}

/**
 * Where setting up the profile stands, over every saved fact, not one page. Each list holds fact
 * statements. Only facts that need review count; combination topics are left out. A status the
 * assistant works toward, never a reason to stop answering.
 */
export interface ProfileSetup {
  complete: boolean;
  /** The pod's AI service is still making topics. */
  findingTopics: string[];
  /** Topics are ready and wait for the person to keep or remove them. */
  toReview: string[];
  /** Topics failed, none were made, or the pod has no AI service to make them: add topics or remove the fact. */
  noTopics: string[];
}

export interface ProfileView {
  facts: FactView[];
  /** Pass to `profile.get` for the next page; absent on the last one. */
  nextOffset?: number;
  setup: ProfileSetup;
}

export interface AddFactsResult {
  added: { id: string; statement: string; retried?: boolean }[];
  already: { id: string; statement: string }[];
  refused: { statement: string; code: 'conflict'; conflictsWith: { id: string; statement: string }; next: string }[];
  /** A home fact was added while the data server cannot look up places. */
  localCoverageWeaker?: boolean;
}

export interface AddTopicsResult {
  added: { id: string; text: string }[];
  /** Topics the person removed before, or the fact already has. */
  skipped: string[];
  /** Set when the pod has an AI service and makes its own topics as well. */
  note?: string;
}

export interface RemoveFactsResult {
  removed: { id: string; statement: string; topics: string[] }[];
  notFound: string[];
}

export interface TopicEdit {
  remove?: string[];
  weight?: { topicId: string; weight: number }[];
  /**
   * Fact ids whose topics the person has just reviewed, stamped after the removes. An unknown fact
   * (`unknown_fact`) or one whose topics are still being made (`topics_pending`) refuses the whole
   * call before anything changes.
   */
  reviewed?: string[];
}

export interface TopicEditResult {
  results: { op: 'remove' | 'weight'; index: number; ok: boolean; id: string; error?: string }[];
}

export interface PickView {
  id: string;
  title: string;
  publication: string;
  url: string;
  publishedAt: string;
  level: PickLevel;
  /** The article's language. The reason is in the pod's configured language. */
  lang: string;
  reason: string;
  /** The saved facts this pick ties to. */
  facts: string[];
}

export type Verdict = 'picked' | 'left_out';

/** What was decided about one story, and why: one sentence on why it matters, or why it was left out. */
export interface StoryVerdict {
  verdict: Verdict;
  reason: string;
  /** Set for every pick. */
  level?: PickLevel;
  /** `assistant`: through `stories.judge`. `pod`: the pod's own AI service picked it. */
  by: 'assistant' | 'pod';
  /** ISO time it was judged, for a verdict the pod stored. */
  at?: string;
}

/** One story that matched the person's topics: its lead report, never any article text. */
export interface ProfileStory {
  /** The lead article's id. Pass it to `stories.judge`. */
  id: string;
  /** The story's key: every report of one event shares it. */
  story: string;
  title: string;
  /** The English headline, when it differs from `title`. */
  titleEn?: string;
  link: string;
  publisher: string;
  publishedAt: string;
  language: string;
  /** The publisher's image, https only. */
  image?: string;
  /** Reports of this story among the matches. */
  reports: number;
  /** The facts whose topics matched it. */
  facts: { id: string; statement: string }[];
  topics: string[];
  /** Absent while nobody has judged it. */
  verdict?: StoryVerdict;
}

export interface StoriesSummary {
  /** Mera News searches the news of this many hours. */
  windowHours: number;
  /** Articles that matched a topic, and the stories they make once reports of one event are merged. */
  articles: number;
  stories: number;
  merged: number;
  topics: { text: string; matches: number }[];
  /** Per fact: the stories that matched it, and how many of those were picked and left out. */
  facts: { id: string; statement: string; matched: number; picked: number; leftOut: number }[];
  picked: number;
  leftOut: number;
  unjudged: number;
  /** Publishers and languages of every article in the run. */
  publishers: number;
  languages: number;
  /** False when the news server had more pages of matches than one run reads. */
  complete: boolean;
}

export interface StoriesPage {
  /** The run this page belongs to: `after` set to `<run>.0` reads it again from the start, with fresh verdicts. */
  run: string;
  summary: StoriesSummary;
  stories: ProfileStory[];
  /** Pass as `after` for the next page; absent on the last one. */
  nextCursor?: string;
  /** Unjudged stories left out of this run because an earlier run (not a peek) returned them. */
  shownBefore: number;
}

export interface JudgeResult {
  saved: { id: string; verdict: Verdict }[];
  /** Stories judged before: the first verdict stands. */
  already: { id: string; verdict: Verdict }[];
  /** Not saved: `unknown_story` (no such article), `reason_not_grounded` (a pick's reason shares no word with its headline; write it again) or `not_available` (muted or already read; never picked). */
  refused: { id: string; code: string; message: string }[];
}

/** One article of a followed story: never any article text beyond its headline. */
export interface FollowedArticle {
  id: string;
  /** The headline in the article's own language (`lang`), or the English one when the pod has only that. */
  title: string;
  /** The English headline, when it differs from `title`. */
  titleEn?: string;
  /** The article's language, `und` when unknown. */
  lang: string;
  publisher: string;
  /** The publisher's three-letter country code, when known. */
  country?: string;
  /** Null once the pod no longer holds the article's link. */
  url: string | null;
  /** The publisher's image, https only. */
  image?: string | null;
  publishedAt: string | null;
}

/** How long a followed story keeps its articles, counted from each article's publication. */
export type StoryKeepFor = '2d' | '1w' | '1m' | 'always';

/** A story the person follows: it grows with every read that finds more of it. */
export interface FollowedStoryView {
  id: string;
  title: string;
  /** True when the title was written by Mera News (the story's label or its search), not a headline. */
  titleIsAi: boolean;
  /** Stories added since the person last looked, shared with the Mera News app. */
  newCount: number;
  /** Stories on its timeline: copies of one count once. */
  articles: number;
  /** The newest article on its timeline. */
  latest: FollowedArticle | null;
  /** ISO time it last grew, or when it was followed. */
  updatedAt: string;
  followedAt: string;
  status: 'active' | 'ended';
  /** How long it keeps its articles; a new follow keeps 2 days, a story followed before the setting existed keeps all. */
  keepFor: StoryKeepFor;
  /** ISO stretches, oldest first, the pod could not check the story: articles published then may be missing. */
  gaps: { from: string; to: string }[];
}

export type SuggestionsState = 'ok' | 'no_facts' | 'topics_pending' | 'first_read_pending' | 'paused' | 'problem';

export interface SuggestionsReply {
  state: SuggestionsState;
  /** One plain sentence on what is happening and when to look again. */
  hint: string;
  nextReadAt: string | null;
  picks: PickView[];
  cursor: string;
  more: boolean;
  /** The pod's pick history started over: these picks count from the beginning. */
  reset?: boolean;
}

export type ReadingState = 'on' | 'pausing' | 'paused';

export interface PodProblem {
  code: string;
  /** Who can fix it: the assistant through a tool, or only the person. */
  who: 'assistant' | 'person';
  fix: string;
}

/** An AI service the pod knows. `baseUrl` is null for one the person names by address. */
export interface AiProvider {
  id: string;
  name: string;
  baseUrl: string | null;
  /** The model suggested for chat and topics. */
  chatModel?: string;
  /** The model suggested for rating articles: a smaller, cheaper one. */
  relevanceModel?: string;
  /** True when the service answers GET /models, so `aiService.models` can fill a picker. */
  listsModels: boolean;
  /** Where the person makes a key for this service; null when it needs none or the person names it. */
  keyUrl: string | null;
  /** The service's terms of use, or null. */
  termsUrl: string | null;
  /** The service's price list, or null. */
  pricingUrl: string | null;
  /** Where to get the program, for a service that runs on this computer. */
  setupUrl?: string;
  /** True for a service that runs on this computer: it needs no key and its first answer can take a minute. */
  local?: true;
}

export interface PodStatus {
  reading: ReadingState;
  everyMinutes: number;
  readingNow: boolean;
  firstReadDone: boolean;
  lastRunAt: string | null;
  nextReadAt: string | null;
  unscored: number;
  counts: { facts: number; topics: number; topicsPending: number; picks: number };
  problems: PodProblem[];
  /** Features the configured data server does not offer, by plain name. */
  limits: string[];
  /**
   * The AI service in use, or null when the pod has none. `model` serves chat and topics,
   * `relevanceModel` rates articles; `reasons` is false while the pod writes no reason for a pick.
   */
  ai: { host: string; model: string; relevanceModel: string; reasons: boolean } | null;
  dataServer: { host: string };
  /** Present only while setting up the profile is not finished. It never blocks reading or chat. */
  setup?: ProfileSetup;
}

/** What the data server answers to a GraphQL request, as it sent it. */
export interface GraphqlReply {
  data?: unknown;
  errors?: { message: string; extensions?: { code?: string; [key: string]: unknown } }[];
}

/** One table of a snapshot. `rows` is absent when the caller already holds this hash. */
export interface SnapshotTable {
  hash: string;
  mode: 'replace' | 'merge';
  rows?: Record<string, unknown>[];
}

/** A batch of named changes from the Mera News app, run by the client's own registered writers. */
export interface CommandRequest {
  /** The schema and command registry versions the caller runs; a difference refuses the batch. */
  schemaVersion: number;
  registry: number;
  /** The table hashes the caller holds, so the snapshot sent back carries only what changed. */
  hashes?: Record<string, string>;
  commands: { name: string; args?: unknown[] }[];
}
export type CommandResult = { ok: unknown } | { error: { code: string; message: string } };
export interface CommandsReply {
  /** One per command, in order; after the first error the rest are `earlier_change_failed`. */
  results: CommandResult[];
  /** The tables after the batch, as `display.snapshot` serves them for the same hashes. */
  snapshot: Snapshot;
}

export interface Snapshot {
  schemaVersion: number;
  registry: number;
  tables: Record<string, SnapshotTable>;
}

/** What onboarding has saved so far, read from the tables the answers live in. */
export interface OnboardingCounts {
  /** Alpha-2 of the person's home country, null before the country step. */
  country: string | null;
  follows: number;
  /** Facts the fact pages added: every fact but the country step's own. */
  facts: number;
  /** Publications starred as preferred. */
  sources: number;
}

/** One card of an onboarding news group: a headline and a link out, never any article text. */
export interface OnboardingCard {
  key: string;
  /** `headline`: a world or country top story. `row`: a story the pod found for a follow or a fact. */
  kind: 'headline' | 'row';
  /** The headline in the article's own language (`language`). */
  title: string;
  /** The English headline, when it differs from `title`. */
  titleEn?: string;
  link: string;
  publisher: string;
  publishedAt: string;
  /** The publisher's image, https only. */
  image?: string;
  /** The article's language, `und` when unknown. */
  language: string;
}

/** The news shown for one answer: the world, the country, a followed story or a fact. */
export interface OnboardingGroup {
  key: string;
  kind: 'world' | 'country' | 'follow' | 'fact';
  /** The country code, the story's label or the fact's statement. */
  subject?: string;
  storyId?: string;
  factId?: string;
  /** `loading` while a follow or fact still waits for its first read. */
  status: 'loading' | 'ready' | 'empty' | 'offline' | 'error';
  cards: OnboardingCard[];
  createdAt: number;
}

/** How one option of a fact card lands: see `onboarding.factCard`. */
export interface FactCardPlan {
  questionnaireAttribute: string | null;
  skillId: string | null;
  /** Saving this option replaces the fact named in `replaces`. */
  isReplace: boolean;
  /** True while the fact it would replace could not be read: it cannot be saved. */
  acceptBlocked: boolean;
  /** Both facts can be true at once; picks the wording of Keep both. */
  canKeepBoth: boolean;
  /** Keep both may be passed as the mode. */
  keepBothOffered: boolean;
}

/** What `onboarding.factCard` answers: the ways to save what was typed. */
export interface FactReading {
  cardId: string;
  options: string[];
  roles: { landing: boolean; skillId: string | null; asTyped: boolean }[];
  topSkillId: string | null;
  plans: FactCardPlan[];
  replaces: { statement: string; topicCount: number; attribute: string | null } | null;
  /** A question Mera needs answered before it can save the fact well. */
  ask: { question: string; options: string[] } | null;
  /** Days (YYYY-MM-DD) read out of what was typed. */
  days: { startsAt: string | null; weekBefore: string | null; endsAt: string | null };
}

/** The pages the chat can be opened from; each opens with that page's own chat. */
export type ChatPage = 'feed' | 'interest' | 'stories' | 'world' | 'checks' | 'library' | 'profile' | 'facts' | 'sources' | 'settings';

/** What the chat was opened on. `article` is the id of the article it is about. */
export type ChatOpenedOn =
  | { kind: 'page'; page: ChatPage; subject?: string }
  /** `pick`: the pod found it for the person. */
  | { kind: 'article'; article: string; title: string; pick?: true }
  /** `draft`: the text to start the composer with, as `open` was given it; never sent. */
  | { kind: 'followStory'; draft?: string };

/** A card under one of Mera's messages. `id` names it to `chat.act`. */
export type ChatCardView =
  /** A question with answers to tap; `answered` once a later message exists. `facts`: each option is a separate fact, so all can be saved. `asWritten`: the person's own words can be saved instead; with no option, that is all the card offers. */
  | { kind: 'choice'; id: string; question: string | null; options: string[]; answered: boolean; facts?: true; asWritten?: true }
  /**
   * Readings of something the person said, to save as a fact. `replaces` is the fact a save would
   * replace. `stale` cards are from an earlier conversation and take no tap. `factId` is the fact a
   * saved card made; `undo` takes a skip back. `days`: read out of what was said, when it has any.
   */
  | { kind: 'facts'; id: string; options: string[]; replaces: { id: string; statement: string; topicCount?: number; /** Both can be true at once: the card asks to add it too. */ canKeepBoth?: true } | null; status: 'pending' | 'saved' | 'skipped'; saved: string[]; stale: boolean; factId?: string; undo?: string; days?: FactReading['days'] }
  /** Facts saved, removed or changed. */
  | { kind: 'factChange'; id: string; action: 'saved' | 'deleted' | 'deleteKept' | 'updated'; statements: string[] }
  /** Facts Mera offers to remove; nothing is removed until `delete` with `remove`. */
  | { kind: 'delete'; id: string; statements: string[]; status: 'pending' | 'removed' | 'kept'; stale: boolean }
  /** Stories to follow. `outcome` per option once followed: following, already or failed. */
  | { kind: 'follow'; id: string; options: { label: string; outcome?: 'following' | 'already' | 'failed' }[]; status: 'pending' | 'followed' | 'addedToProfile' | 'dismissed' | 'expired' }
  /**
   * Changes Mera proposes. `chooseOne`: the actions are alternatives and one is applied. Only the
   * waiting proposal takes a tap; an older one is `expired`. `undo` takes an applied one back.
   */
  | { kind: 'proposal'; id: string; explanation: string; expectedEffects: string; actions: unknown[]; chooseOne: boolean; status: 'pending' | 'applied' | 'cancelled' | 'expired'; undo?: string };

/** One thing Mera did or is doing in a turn. */
export interface ChatStep {
  id: string;
  kind: 'think' | 'facts' | 'web' | 'place' | 'ask' | 'skill' | 'remove' | 'link' | 'pen';
  label: Words;
  state: 'now' | 'done' | 'failed';
}

export interface ChatMessageView {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** The turn failed with this text on screen. */
  failed?: true;
  /** The person stopped the turn here. */
  stopped?: true;
  /** True for a message of an earlier conversation. */
  earlier?: true;
  /** What Mera did for this message, in order. */
  steps?: ChatStep[];
  cards: ChatCardView[];
}

export interface ChatView {
  conversationId: string | null;
  openedOn: ChatOpenedOn | null;
  /** A turn is running: `send` is refused and `stop` ends it. */
  busy: boolean;
  /** What the running turn is doing, as a key such as `thinking`; null when nothing is shown. */
  phase: string | null;
  /** Why the last turn ended without an answer, such as `leg-cap` or `turn-failed`; null when it answered. */
  terminal: string | null;
  /** The last turn failed having changed nothing, so `retry` may send it again. */
  canRetry: boolean;
  /** The chat refuses new messages (a safety block). */
  blocked: boolean;
  /** The current conversation, oldest first. */
  messages: ChatMessageView[];
}

/** What `chat.act` does to a card. */
export type ChatAction = { card: string } & (
  | { type: 'choice'; option: string }
  | { type: 'follow'; labels: string[] }
  | { type: 'dismissFollow' }
  /** Days as in `onboarding.addFact`; one left out is saved as the card shows it, with `startsAt` its `weekBefore`. */
  | { type: 'saveFacts'; option: number; keepBoth?: boolean; startsAt?: string | null; endsAt?: string | null }
  | { type: 'skipFacts' }
  | { type: 'delete'; choice: 'remove' | 'keep' }
  | { type: 'proposal'; choice: 'apply' | 'cancel'; option?: number }
  /** On a `facts` card: follow a reading as a story instead, the first one when none is named. */
  | { type: 'factsToStory'; option?: number }
  /** On a `follow` card: save it as a fact instead, or ask for more stories. */
  | { type: 'followToFact' }
  | { type: 'moreStories' }
  /** On a `choice` card whose options are facts: save them all, or the words as the person wrote them. */
  | { type: 'allChoices' }
  | { type: 'asWritten' }
);

// --- What the website shows ----------------------------------------------------------------------
// Contract version 2 and later. One shape per thing a page draws, the same on both sides of a route.

/** Words the pod picked: a key of the website's own texts with its values, or plain text (a model's words, a name). */
export interface Words {
  key?: string;
  vars?: Record<string, string | number>;
  text?: string;
}

/** One page of a list; `cursor` goes back as `after`, null on the last page. */
export interface Page<T> {
  items: T[];
  cursor: string | null;
}

/** A change that can be taken back once with `undo.run`, for 10 minutes (hiding a publication: 55 seconds). */
export interface Undo {
  undo: string;
}

/** An article as a card, a row or the article page shows it: never any article text. */
export interface ArticleView {
  /** The article's id. */
  id: string;
  /** The id of the pod's own row for it, null for an article the pod did not find for the person. */
  suggestionId: string | null;
  /** The headline in the article's own language (`lang`), or the English one when the pod has only that. */
  title: string;
  /** The English headline, when it differs from `title`. */
  titleEn?: string;
  /** `und` when unknown. */
  lang: string;
  publisher: string;
  publisherId: string | null;
  /** The publisher's country, alpha-3. */
  country: string | null;
  /** The town or region the story is about. */
  place: string | null;
  url: string | null;
  /** The publisher's image, https only. */
  image: string | null;
  publishedAt: string | null;
  /** The person starred or subscribed to its publication. */
  starred: boolean;
  saved: 'later' | 'archive' | null;
  opened: boolean;
  /** The person said what is wrong with it. */
  feedback: boolean;
  /** The followed story it belongs to. */
  storyId: string | null;
}

/** `reason`: the note is there. `reading`: waits to be rated. `notRead`: fetched, and Mera has not read it. */
export type NoteState = 'reason' | 'writing' | 'reading' | 'paused' | 'off' | 'failed' | 'discarded' | 'notRead';

/** An article the pod found for the person. */
export interface PickArticle extends ArticleView {
  /** Null while it is not rated. */
  level: PickLevel | null;
  /** `facts` holds the statements it matched, filled only while there is no reason. */
  note: { state: NoteState; text: string | null; facts: string[] };
  /** The strict filter that would have left it out, when Mera kept it anyway. */
  filtered: string | null;
}

// Feed, article, feedback

export type FeedSort = 'picked' | 'priority' | 'newest';

export type FeedRow =
  | { kind: 'card'; key: string; compact: boolean; isNew: boolean; seen: boolean; reserveNote: boolean; moreReports: number | null; article: PickArticle }
  /** Above the stories Mera has not read: `count` of them follow. */
  | { kind: 'divider'; count: number };

export interface FeedPage {
  /** `noProfile`: there is no fact, so there is no Feed and `rows` is empty. */
  state: 'noProfile' | 'ready';
  /** Pass to the next `feed.open`. */
  session: string;
  /** The order started over: show it from the top. */
  reset: boolean;
  rows: FeedRow[];
  /** Rows in all, and how many of them are picks. */
  total: number;
  picks: number;
  /** Picks that wait for the next session, so nothing moves under the reader. */
  held: number;
  /** High or Medium picks that landed below a lower row the person has not read. */
  newAbove: number;
  progress: Progress | null;
  bar: { line: 'count' | 'updating' | 'ai' | 'news'; count: number };
}

/** What a running read is doing. `done` and `total` are 0 for a stage with no numbers. */
export interface Progress {
  stage: 'fetching' | 'downloading' | 'grouping' | 'analysing' | 'summarising' | 'preparing';
  index: number;
  done: number;
  total: number;
}

export interface FeedCounts {
  /** Articles the news server took in today; null when it does not say. */
  published: number | null;
  analysed: number;
  relevant: number;
  read: number;
  lastRunAt: string | null;
  /** `page` is the settings page that fixes it. */
  problem: { message: string; page: string | null } | null;
}

/** Where an article was opened from. */
export type ArticleSurface = 'feed' | 'fact' | 'story' | 'saved' | 'explore' | 'search';
export type RelatedSort = 'best' | 'newest' | 'oldest';

export type ArticleReply = { kind: 'pick'; article: PickArticle; moreReports: ArticleView[] } | { kind: 'plain'; article: ArticleView };

export interface RelatedPage extends Page<ArticleView> {
  /** The list started over: replace what is shown, do not add to it. */
  restarted: boolean;
  /** A report by a publication the person subscribes to. */
  subscribed: ArticleView | null;
  /** About how many reports there are in all, `moreReports` included: on the first page only, null when not known. */
  count: number | null;
}

/** One level of "What's wrong with this story?". */
export interface FeedbackLevel {
  id: string;
  title: Words;
  note?: Words;
  rows: FeedbackRow[];
}
export interface FeedbackRow {
  id: string;
  icon: string;
  label: Words;
  hint?: Words;
  /** The level this row opens. */
  opens?: FeedbackLevel;
  /** The answer this row gives, for `feedback.answer`. */
  leaf?: string;
  /** Something the page does itself. */
  does?: 'tellMera' | 'openFact' | 'pickCountry';
  factId?: string;
  /** Asked before the answer is sent. */
  confirm?: { title: Words; body: Words };
}
export interface FeedbackView {
  title: string;
  because: string | null;
  root: FeedbackLevel;
  answers: FeedbackAnswer[];
}
/** An answer given since the menu was last closed. `cause`: it changed the profile, or names a mistake of Mera's or of the publisher's. */
export interface FeedbackAnswer {
  leaf: string;
  said: Words;
  cause: 'config' | 'system' | 'source';
}

// Profile

export type FactFeedLevel = 'low' | 'medium' | 'high';

export interface FactCard {
  id: string;
  title: string;
  statement: string;
  topics: number;
  /** Null: it never had a story. */
  stats: { high: number; medium: number; low: number; unread: number; waiting: number; newestAt: string | null; lastNewAt: string | null } | null;
  step: 'finding' | 'fetching' | 'failed' | 'unloaded' | 'empty' | 'noTopics' | null;
  /** `share` is 0 to 1, null whenever it cannot be measured. */
  work: { kind: 'finding' | 'fetching' | 'reading' | 'writing'; share: number | null } | null;
  /** Days are YYYY-MM-DD. */
  startsAt: string | null;
  endsAt: string | null;
  level: FactFeedLevel;
  /** It says where the reader lives. */
  home: boolean;
}

export interface FactPage {
  card: FactCard;
  articles: PickArticle[];
  /** ISO time each article was found, by article id. */
  addedAt: Record<string, string>;
  discarded: PickArticle[];
  topics: { id: string; text: string; stories: number }[];
  showLess: { id: string; text: string }[];
  /** Mera makes this fact's topics. */
  topicsAuto: boolean;
  canSuggest: boolean;
  askRemoval: boolean;
  /** `id` is an alpha-3 country code. */
  places: { id: string; label: string }[];
  /** News from any country counts. */
  anywhere: boolean;
  weekBefore: string | null;
  /** The fact after this one in the list. */
  next: { id: string; statement: string } | null;
}

/** One change to a fact. Days are YYYY-MM-DD, places alpha-3; topics and places are taken back by their id. */
export type FactEdit =
  | { topicsAuto: boolean }
  | { addTopic: string }
  | { showLess: string }
  | { undoShowLess: string }
  | { level: FactFeedLevel }
  | { startsAt: string | null }
  | { endsAt: string | null }
  | { addPlace: string }
  | { removePlace: string }
  | { anywhere: true };

export interface ProfileChange {
  id: string;
  at: string;
  source: string;
  text: Words;
  undone: boolean;
  canUndo: boolean;
}

// Explore, publications, search

export type Side = 'places' | 'publications';

export interface ExploreTab {
  id: string;
  kind: 'world' | 'country' | 'region' | 'town' | 'publication';
  label: string;
  /** The label as a screen reader says it. */
  full: string;
  flag?: string;
  removable: boolean;
  publisherId?: string;
  starred?: boolean;
}
export interface ExploreTabs {
  places: ExploreTab[];
  publications: ExploreTab[];
}
export interface PlaceRef {
  /** Alpha-2. */
  countryCode: string;
  region: string | null;
  city: string;
  normalized: string;
}
export type ExploreAdd =
  | { kind: 'country'; alpha2: string }
  | { kind: 'place'; place: PlaceRef }
  | { kind: 'publication'; publisherId: string; name: string; country: string | null; star?: true };
export interface ExploreList extends Page<ArticleView & { sources: number | null }> {
  state: 'ok' | 'gathering' | 'unreachable';
  sortable: boolean;
  /** The list covers this many hours; null when the news server does not say. */
  hours: number | null;
}
/** `open` is the position of the tab that is already there, null when there is none. */
export interface FoundPlaces {
  countries: { alpha2: string; name: string; flag: string; open: number | null }[];
  towns: { place: PlaceRef; name: string; region: string | null; country: string; open: number | null }[];
  /** False when the news server cannot look up towns. */
  towned: boolean;
  /** The town search failed; the countries still stand. */
  failed?: true;
}
export interface FoundPublications {
  publications: { publisherId: string; name: string; country: string | null; countryName: string | null; open: number | null }[];
  /** The search over every publication failed; the ones shown are of the reader's country only. */
  failed?: true;
}

export type PublicationChoice = 'none' | 'hidden' | 'preferred' | 'subscribed';
export interface PublicationRef {
  publisherId: string | null;
  name: string;
  /** Alpha-3. */
  country: string | null;
}
export interface PublicationRow extends PublicationRef {
  countryName: string | null;
  flag: string;
  choice: PublicationChoice;
  /** False without a `publisherId`. */
  canSubscribe: boolean;
  fromCountry: string | null;
}
export interface PublicationPage extends PublicationRow {
  /** The name to draw. `name` is the one preferences go by: send that one back. */
  shownName: string;
  /** The news server knows this publication. */
  known: boolean;
  /** The news server could not be asked: only what this computer knows is here. */
  failed?: true;
  official: 'government' | 'agency' | null;
  homepage: string | null;
  languages: string[];
  categories: string[];
  /** How well it reads on a phone, 0 to 100. */
  score: number | null;
  subscribeUrl: string | null;
  /** Articles opened there in the last 30 days. */
  opened30: number;
  askSubscribed: boolean;
}
export interface CountryRow {
  alpha3: string;
  name: string;
  flag: string;
}
/** An article the person opened, and when. */
export interface Visit {
  article: ArticleView;
  at: string;
}

// Stories and Library

/** A followed story and its whole timeline, copies of one event folded into one entry. */
export interface StoryPage {
  story: FollowedStoryView;
  /** False with no AI service: the pod fetches nothing for it then. */
  grows: boolean;
  entries: { article: ArticleView; copies: ArticleView[]; isNew: boolean }[];
  /** Entries, so copies count once. */
  articles: number;
}
export interface StoryFilter {
  countries: string[];
  languages: string[];
  publications: string[];
}
/** What to follow: `label` is shown, `search` finds it. */
export interface StoryIdea {
  label: string;
  search: string;
}

export type SavedList = 'later' | 'archive';
/** The app's own stored values. */
export type SavedGroupBy = 'newest' | 'facts' | 'priority';
export interface SavedPage {
  groupBy: SavedGroupBy;
  groups: { title: Words | null; articles: PickArticle[] }[];
  total: number;
}
/** `labels` holds the file's own words. */
export interface ExportRequest {
  what: 'saved' | 'archive' | 'story';
  storyId?: string;
  ids: string[] | 'all';
  reasons: boolean;
  images: boolean;
  format: 'markdown' | 'json';
  labels: Record<string, string>;
}
export interface ExportFile {
  name: string;
  text: string;
}

/** The last 30 days, counted on this computer from what it already keeps. */
export interface ActivityFigures {
  /** Only the ones with data, in the order to show them. */
  cards: ('publications' | 'languages' | 'days' | 'opened' | 'fresh' | 'now' | 'top')[];
  publications: { name: string; country: string | null; publisherId: string | null; visits: number; lastAt: string; daysAgo: number }[];
  countries: { alpha3: string; publications: number; articles: number }[];
  languages: { code: string; articles: number; share: number }[];
  /** `day` is YYYY-MM-DD, `weekday` 0 for Sunday. */
  days: { day: string; count: number; weekday: number }[];
  daysRead: number;
  opened: number;
  fresh: { medianHours: number | null; bands: number[]; sampled: number; total: number };
  now: { saved: number; following: number };
}

/** A change to the profile Mera offers. */
export interface Offer {
  id: string;
  kind: 'duplicate' | 'broad' | 'staleTopic' | 'staleFact' | 'incoherent' | 'places' | 'followInstead';
  summary: Words;
  /** Saying yes removes a fact. */
  takesFact: boolean;
}
/** What the feedback sheet hands the chat: every answer in the words shown, and the screen it was left from. */
export interface FeedbackHandoff {
  answers: { cause: 'config' | 'system' | 'source'; question: string; answer?: string }[];
  screen: string;
  /** The fact that brought the story. */
  fact?: string;
}
/** A notification in the Inbox. `opens` is what a click on it does. */
export interface Note {
  id: string;
  type: string;
  unread: boolean;
  at: string;
  title: Words;
  body: Words;
  /** `note` is sent as the reader's first message (chat.open's `note`); `draft` only fills the box. */
  opens: { chat: ChatPage; draft?: string; note?: Words } | { article: string } | { ended: true } | { plan: true } | null;
}
export interface TuneUp {
  changes: { id: string; text: string }[];
  /** `conflicts`: English headlines of stories the reader liked that speak against the change. */
  questions: { id: string; question: string; why: string; conflicts: string[]; options: Words[]; picked: number }[];
}

// Settings and setup

export type SetupStep = 'live' | 'trust' | 'follow' | 'facts' | 'feed' | 'ending';
export interface SetupState {
  done: boolean;
  step: SetupStep;
  /** The steps of this case, in order. */
  steps: SetupStep[];
  /** What each step has so far. */
  added: { live: number; trust: number; follow: number; facts: number };
  ai: boolean;
  agent: boolean;
}

export interface Prefs {
  startupTab: 'feed' | 'stories' | 'explore' | 'library';
  /** New stories join the Feed as they arrive. */
  autoInsert: boolean;
  minimap: boolean;
  relatedSort: RelatedSort;
}
/** `host` only: the whole address is a secret. */
export type NotifyView = Record<'ntfy' | 'webhook', { on: boolean; saved: boolean; host: string | null }>;
/** Without `url` the saved address stays. */
export interface NotifyChange {
  ntfy?: { on: boolean; url?: string };
  webhook?: { on: boolean; url?: string };
}
export type TableRow = Record<string, string | number | boolean | null>;
export interface DataView {
  bytes: number;
  freeBytes: number | null;
  rows: { key: string; count: number }[];
}

/** Where the news comes from, as `newsSource.get` answers. */
export interface NewsSourceView {
  /** 'own' for http://127.0.0.1:<port>, 'mera' for https://api.mera.news and 'other' for any other address. */
  kind: 'mera' | 'own' | 'other';
  url: string;
  /** A Mera News key is saved, wherever the news comes from now. */
  keySaved: boolean;
  /** MERA_POD_DATA_API_KEY is set: it wins over every saved key. */
  keyFromApp: boolean;
  /** The other news server connected before; its key is saved with it. */
  other: { host: string; url: string } | null;
}

export type NewsSourceChange = { kind: 'mera'; apiKey?: string } | { kind: 'own'; url: string } | { kind: 'other'; url?: string; apiKey?: string };

/** What a news server answered to the test question. */
export interface SourceCheck {
  state: 'ok' | 'key_refused' | 'limit' | 'unreachable' | 'bad_certificate' | 'not_a_news_server' | 'search_off' | 'getting_ready' | 'too_old';
  at: string;
  lastArticleAt: string | null;
  articles24h: number | null;
}

export interface PodServices {
  /**
   * Contract version 2 and later. Chat with Mera, as the Mera News app runs it, through the pod's AI
   * service. There is one live conversation; it is kept across restarts. Chat never searches the web
   * and never checks facts on the web. Errors: `no_ai_service` with no AI service, `not_found` for an
   * article the news server does not know, `bad_input`, `unknown_card`, `card_expired`, and
   * `card_blocked` for a fact card whose fact to replace is gone or could not be read. Message
   * text is never logged.
   */
  chat: {
    /**
     * Opens the chat on a page, on an article (by id; `follow` also asks Mera to follow its story),
     * or on following a story. `note` on a page is sent as the reader's first message. `feedback` on an
     * article hands over the answers already given in the feedback sheet. A turn still running keeps its conversation whatever is asked; else a
     * different context starts a new conversation.
     */
    open(on: { page: ChatPage; subject?: string; note?: string } | { article: string; follow?: true; feedback?: FeedbackHandoff } | { followStory: true; draft?: string }): Promise<ChatView>;
    /** Sends 1 to 2000 characters. Not accepted while a turn runs or the chat is blocked. */
    send(text: string): Promise<{ accepted: boolean }>;
    /** Ends the running turn; the text so far stays. */
    stop(): void;
    /** Sends the failed turn again when `canRetry`; answers whether it did. */
    retry(): boolean;
    /** Starts a new conversation. */
    newChat(): Promise<ChatView>;
    /** Messages of earlier conversations, newest page first; `before` is the `cursor` of the page before. */
    older(before?: string): Promise<{ messages: ChatMessageView[]; more: boolean; cursor: string | null }>;
    /** Acts on a card of the current conversation, as a tap in the app does. */
    act(action: ChatAction): Promise<ChatView>;
    view(): Promise<ChatView>;
    /** Calls `listener` with a fresh view after any change, at most every 50 ms. Returns a function that stops it. */
    watch(listener: (view: ChatView) => void): () => void;
  };
  /**
   * Contract version 2 and later. Onboarding as the Mera News app runs it, step by step, through the
   * client's own onboarding modules, so the profile it makes is the one the app would make. Errors
   * are `bad_input`, `unknown_fact`, `unknown_card`, `follow_failed` and `write_failed`, and never
   * quote what was typed. With no AI service the model tasks fall back and send nothing anywhere.
   */
  onboarding: {
    /**
     * Where onboarding stands. `done` is true once it finished (or for a profile that had facts before
     * onboarding existed). `step` is the stored step, else the first one whose answer is missing.
     * `slots` names the follow and fact each page holds. `steps` lists the pages in order, without
     * notifications. `samples` are example profile lines for an empty fact page.
     */
    state(): Promise<{ done: boolean; step: string; counts: OnboardingCounts; slots: Partial<Record<'follow1' | 'follow2' | 'fact1' | 'fact2', string>>; steps: string[]; dotCount: number; samples: string[] }>;
    /** Marks onboarding as begun and starts the work behind it; answers `state()`. */
    start(): ReturnType<PodServices['onboarding']['state']>;
    /** Stores the page the person is on; an unknown step is `bad_input`. Answers `state()`. */
    go(step: string): ReturnType<PodServices['onboarding']['state']>;
    /** Marks onboarding done, forgets the stored step and starts a read. */
    finish(): Promise<{ done: true }>;
    /** Countries whose name starts with or contains `query`, in the pod's language. An empty query with a two-letter `region` gives that one country. */
    countries(query: string, region?: string): Promise<{ countries: { alpha2: string; alpha3: string; name: string }[] }>;
    /** Saves the home country (alpha-2) and its home fact, replacing an earlier country's. */
    saveCountry(alpha2: string): Promise<{ counts: OnboardingCounts }>;
    /** One group per answer, newest answer first and the world last, each with up to 20 cards. */
    news(): Promise<{ groups: OnboardingGroup[] }>;
    /**
     * Stories to follow: Mera's pick from today's country and world headlines (`fromMera`), asked once
     * per country and language, else example stories in English and none in another language. Rows
     * once answered stay.
     */
    hotTopics(): Promise<{ rows: string[] | null; loading: boolean; fromMera: boolean }>;
    /**
     * Story options for what was typed (1 to 80 characters); the typed words lead (`own`) unless Mera has
     * a row for them. `headline`: the words are an article's own headline, up to 500 characters.
     */
    completeFollow(typed: string, options?: { headline?: boolean }): Promise<{ options: { label: string; search: string; own?: true }[] }>;
    /** Follows a story for a follow page, replacing the one that page held. Fails with `follow_failed`. */
    follow(slot: 'follow1' | 'follow2', choice: { label: string; search: string }): Promise<{ storyId: string }>;
    /**
     * A fact card for what was typed after "I" (1 to 300 characters): Mera's readings, then the words as
     * written. `roles` and `plans` say per option how it lands; `replaces` is the home fact a home
     * option would replace. The card is held by `cardId` for `addFact`; nothing is saved yet.
     */
    factCard(typed: string): Promise<FactReading>;
    /** Saves option `option` of a held card, with its days when given. A card no longer held is `unknown_card`. Topics start being made. */
    addFact(cardId: string, option: number, mode: 'replace-or-add' | 'keep-both', days?: { startsAt?: string | null; endsAt?: string | null }): Promise<{ outcome: 'added' | 'kept-both' | 'replaced'; factId: string; statement: string }>;
    /** Deletes a fact `addFact` saved and puts back the home fact it replaced. */
    takeBackFact(factId: string): Promise<{ removed: true }>;
    /** Records the fact a fact page holds, deleting the one it held before. */
    confirmFact(slot: 'fact1' | 'fact2', factId: string): Promise<{ confirmed: true }>;
    /** A fact's topics and whether they are still being made. */
    topics(factId: string): Promise<{ status: 'pending' | 'done' | 'error'; topics: { id: string; text: string }[] }>;
    /** Removes a topic after a short undo window, and never makes it again. */
    removeTopic(topicId: string): Promise<{ removed: true }>;
    /** Takes back a `removeTopic` still inside its undo window. */
    undoRemoveTopic(topicId: string): Promise<{ undone: boolean }>;
    /** Makes more topics for a fact and answers once they are in. */
    moreTopics(factId: string, skillId?: string): Promise<{ added: number }>;
    /** Makes a fact's topics again after they failed. */
    retryTopics(factId: string, skillId?: string): Promise<{ retrying: true }>;
    /** Up to 12 publications to star: ones seen on the onboarding cards, then the home country's. Empty when the data server cannot say. */
    outlets(): Promise<{ outlets: { id: string; name: string; countryCode: string; starred: boolean }[]; loading: boolean }>;
    /** Publications matching `query` (2 to 200 characters). */
    searchSources(query: string): Promise<{ publishers: { id: string; name: string; countryCode: string; countryName: string | null; starred: boolean }[] }>;
    /** Stars a publication, or takes its star away. */
    toggleSource(source: { publisherId: string; name: string; countryCode: string }): Promise<{ starred: boolean; counts: OnboardingCounts }>;
  };
  profile: {
    get(options?: { offset?: number }): Promise<ProfileView>;
    addFacts(statements: string[]): Promise<AddFactsResult>;
    removeFacts(ids: string[]): Promise<RemoveFactsResult>;
    editTopics(edit: TopicEdit): Promise<TopicEditResult>;
    /**
     * Contract version 2 and later. Saves topics written outside the pod for one fact, at most 12,
     * each 1 to 80 characters, and marks the fact's topics done. Topics the person removed before and
     * ones the fact already has are skipped. An unknown fact id fails with code `unknown_fact`.
     */
    addTopics(factId: string, texts: string[]): Promise<AddTopicsResult>;
  };
  suggestions: {
    /**
     * `since`: a cursor, 'all' to replay, or absent for "after the last pick delivered". `fits`: a
     * caller with a size limit says whether a page of picks fits; the page is cut until it does (never
     * below one pick), and only the picks returned count as delivered, so a cut loses none. `peek`
     * delivers nothing, so a reader that only shows picks never takes them from another caller.
     */
    get(options: { since?: string; limit: number; fits?: (picks: PickView[]) => boolean; peek?: boolean }): Promise<SuggestionsReply>;
  };
  reading: {
    status(): Promise<PodStatus>;
    set(change: { paused?: boolean; everyMinutes?: number }): Promise<PodStatus>;
    /** Contract version 2 and later. Starts a read: `ran`, `busy`, `debounced`, or `paused` while reading is paused. */
    readNow(): Promise<string>;
  };
  /** Contract version 2 and later. */
  aiService: {
    /**
     * Tests, saves and switches to the person's OpenAI-compatible AI service, with no restart.
     * `baseUrl` is https, or http on this computer; `model` serves chat and topics and
     * `relevanceModel` (default `model`) rates articles. Without `apiKey` the saved key is used for
     * the same origin, and none for a new one. `reasons` turns the reason written for each pick on or
     * off (default: as it is). Before anything is saved, one short request per model goes to the
     * address: a refusal fails with code `ai_test_failed` and a sentence saying why, and nothing
     * changes. A bad value fails with `bad_input`. Once saved, the address, models and key go to
     * pod.json and secrets.json and take effect at once; topics that failed are made again and a
     * read starts. The answer is only `{ set: true }`: the key is never returned.
     */
    set(change: { baseUrl: string; model: string; relevanceModel?: string; apiKey?: string; reasons?: boolean }): Promise<{ set: true }>;
    /**
     * The chat models the service at `baseUrl` lists, sorted, for a picker. Without `apiKey` the
     * saved key is used for the same origin. Fails with `ai_models_failed` and a sentence saying why.
     */
    models(query: { baseUrl: string; apiKey?: string }): Promise<{ models: string[] }>;
    /** The services the pod knows, with their addresses and suggested models. */
    providers(): readonly AiProvider[];
    /** Turns the reason written for each pick on or off. Fails with `no_ai_service` while there is none. */
    setReasons(on: boolean): Promise<{ set: true }>;
    /** Removes the AI service and its key, at once and with no restart. Refused while the key comes from the environment. */
    clear(): Promise<{ set: true }>;
  };
  /**
   * Contract version 2 and later. Where the news comes from: Mera News with the person's key, the
   * store on this computer, or another news server. No call restarts the pod; a change applies at
   * the next start. A key is never returned, and each key is kept with the one address it belongs to.
   */
  newsSource: {
    get(): Promise<NewsSourceView>;
    /**
     * 'mera': the key (16 to 200 characters) is tested against Mera News first; a refusal fails with
     * `data_key_refused` and an unreachable server with `data_server_unreachable`, and nothing is
     * saved. Without a key the saved one is tested and used, else `no_saved_key`. 'own': the url must
     * be http://127.0.0.1:<port>, else `bad_input`; saved keys are kept. 'other': address and key are
     * tested first and saved together or not at all; without a url the one connected before is used,
     * else `no_saved_server`. A key, and 'other', are refused with `key_from_app` while the
     * environment sets the key. `check` is what the test found.
     */
    set(change: NewsSourceChange): Promise<{ set: true; check?: SourceCheck }>;
    /** Asks the news server in use the test question, with its key. Costs one request. */
    check(): Promise<SourceCheck>;
    /** Forgets the saved key of Mera News, or the address and key of the other server. Fails with `in_use` for the one the news comes from. */
    forget(which: 'mera' | 'other'): Promise<{ ok: true }>;
  };
  /** Contract version 2 and later. */
  stories: {
    /**
     * One page of every story that matches the person's topics, each with its verdict when it has one.
     * A call without `after` starts a run (one made in the last minute for the same topics is reused);
     * `after` continues it. `limit` is 0 to 1000 (default 20); 0 returns the summary only. Without
     * `peek`, the unjudged stories returned are recorded as shown, and later runs leave them out for 72
     * hours; `peek` records nothing, for a page that only shows stories. `fits` works as in
     * `suggestions.get`, and is given the page's summary too. An `after` from a run the pod no longer holds fails with `run_expired`.
     * `fact` limits the run to the stories that fact's topics matched, with the summary counted for
     * that fact only, and its own run and cursor, so each fact can load and page on its own; what
     * another run already fetched is not fetched again. An unknown fact, or an `after` from a run for
     * another fact, fails with `bad_input`.
     */
    forProfile(options?: { fact?: string; after?: string; limit?: number; peek?: boolean; fits?: (stories: ProfileStory[], summary: StoriesSummary) => boolean }): Promise<StoriesPage>;
    /**
     * Saves one verdict per story, by the `id` `forProfile` gave: picked (with a level) or left out,
     * each with a one-sentence reason. A story keeps its first verdict, whichever report is named. A
     * pick becomes one of the pod's own picks, so `suggestions.get`, the notifiers and the Mera News app
     * get it; a story left out never shows as a pick. At most 500 at once; a bad item fails the call
     * with `bad_input` before anything is saved.
     */
    judge(verdicts: { id: string; verdict: Verdict; reason: string; level?: PickLevel }[]): Promise<JudgeResult>;
  };
  /** Contract version 2 and later. The stories the person follows, as the Mera News app shows them. */
  followed: {
    /** Every followed story: those with new articles first, then the most recently updated. */
    list(): Promise<{ stories: FollowedStoryView[] }>;
    /**
     * One story and a page of its timeline, newest first, copies of one event folded into one entry
     * (`copies` counts the others). `limit` is 1 to 50 (default 20); `cursor` goes back as `after`.
     * `markSeen: true` clears its new count, also in the Mera News app, so a page that only shows the
     * story leaves it out; `story.newCount` is the count before it was cleared. An unknown id fails
     * with `unknown_story`.
     */
    get(id: string, options?: { after?: string; limit?: number; markSeen?: boolean }): Promise<{ story: FollowedStoryView; entries: { head: FollowedArticle; copies: number }[]; cursor: string | null; more: boolean }>;
    /**
     * Follows a story by what to search for: `text` is 1 to 80 characters, kept as written. `label`
     * (default `text`) is its title; `fromArticleId` seeds it with that article, and then both can be a
     * headline of up to 500 characters. Following the same
     * search again answers `already` with the story's id. The story grows only while the pod reads
     * the news, which needs an AI service; `hint` says so.
     */
    follow(input: { text: string; label?: string; fromArticleId?: string }): Promise<{ id: string; state: 'followed' | 'already'; hint: string }>;
    /** Stops following and stops its search. An unknown id fails with `unknown_story`. */
    unfollow(id: string): Promise<{ removed: true }>;
    /** Takes an article, with the copies folded with it, off the story's timeline for good. */
    removeArticle(id: string, articleId: string): Promise<{ removed: true }>;
    /**
     * Sets how long the story keeps its articles. A shorter setting deletes the older articles at
     * once, except bookmarked ones and those with no known date, also on a paired phone.
     */
    setKeepFor(id: string, keepFor: StoryKeepFor): Promise<{ keepFor: StoryKeepFor }>;
    /** One story with its whole timeline, at most 2,000 articles. Marks nothing. */
    page(id: string): Promise<StoryPage>;
    /** Clears the story's new count, also in the Mera News app: only for a story the person opened. */
    /** Without an id: the page of followed stories was opened, which puts out its first dot. */
    seen(id?: string): Promise<{ ok: true }>;
    /** Stories Mera suggests from the profile, for an empty Follow a story. */
    ideas(): Promise<{ rows: StoryIdea[] }>;
    /** Stories to follow from today's headlines. `settled` is false while they are still being found. */
    trending(): Promise<{ rows: StoryIdea[]; settled: boolean }>;
  };
  /** Contract version 2 and later. Takes back a change that answered an `Undo`. An unknown, used or old token is `expired`. */
  undo: { run(token: string): Promise<{ ok: true }> };
  /**
   * Contract version 2 and later. The Feed as the Mera News app orders it. The pod keeps the order of
   * each open page as a session, so nothing moves under the reader; `open` also refreshes it.
   */
  feed: {
    open(q: { session: string | null; sort: FeedSort; deepest: string | null; onScreen: string[]; limit: number; reset?: true }): Promise<FeedPage>;
    /** Article ids that were on screen. */
    seen(ids: string[]): Promise<{ ok: true }>;
    /** Asks the news server: never call it on a timer. */
    counts(): Promise<FeedCounts>;
    refresh(): Promise<{ started: boolean }>;
  };
  /** Contract version 2 and later. One article, by its id. `related` asks the news server. */
  article: {
    get(id: string): Promise<ArticleReply>;
    /** Articles of its publication opened in the last 30 days. */
    visits(id: string): Promise<{ publication: string; count: number }>;
    related(q: { id: string; sort: RelatedSort; after: string | null; from?: string }): Promise<RelatedPage>;
    /** The person opened it: only for one they picked. */
    opened(id: string, surface: ArticleSurface): Promise<{ ok: true }>;
    /** The person went on to the publisher's own page. */
    visited(id: string): Promise<{ ok: true }>;
  };
  /** Contract version 2 and later. "What's wrong with this story?", by article id. */
  feedback: {
    open(id: string): Promise<FeedbackView>;
    /** On the level `wrong_place`, the leaf without a `value` means none of its places: Mera looks for the right one again. */
    answer(id: string, a: { leaf: string; path: string[]; value?: string }): Promise<Omit<FeedbackAnswer, 'leaf'>>;
    /** Ends it. Null when nothing was answered. */
    close(id: string): Promise<({ changed: number; mistakes: number } & Undo) | null>;
  };
  /** Contract version 2 and later. The facts as the Profile page shows them. */
  facts: {
    /** The home fact first, then the newest. */
    cards(): Promise<{ facts: FactCard[] }>;
    page(id: string, sort: 'priority' | 'newest'): Promise<FactPage>;
    topicArticles(id: string, topicId: string): Promise<{ topic: string; articles: PickArticle[] }>;
    edit(id: string, change: FactEdit): Promise<FactPage>;
  };
  /** Contract version 2 and later. The latest 100 changes to the profile. */
  changes: {
    list(): Promise<{ changes: ProfileChange[] }>;
    undo(id: string): Promise<{ ok: true }>;
  };
  /** Contract version 2 and later. The person's places and publications, and their news. */
  explore: {
    tabs(): Promise<ExploreTabs>;
    /** `setup`: the first country is also saved as the person's own place, and its town as their home town. */
    add(what: ExploreAdd, opts?: { setup?: true }): Promise<ExploreTabs & { side: Side; open: number }>;
    remove(side: Side, id: string): Promise<ExploreTabs & Undo>;
    order(side: Side, ids: string[]): Promise<ExploreTabs>;
    list(q: { id: string; sort: 'headlines' | 'latest'; after: string | null }): Promise<ExploreList>;
    findPlaces(text: string): Promise<FoundPlaces>;
    /** An empty text gives the list to show before typing. */
    findPublications(text: string): Promise<FoundPublications>;
    search(text: string, after: string | null): Promise<Page<ArticleView>>;
  };
  /** Contract version 2 and later. */
  publications: {
    page(q: { publisherId: string } | { name: string; country: string | null }): Promise<PublicationPage>;
    articles(q: { publisherId: string; sort: 'latest' | 'headlines'; after: string | null }): Promise<Page<ArticleView> & { sortable: boolean }>;
    history(ref: PublicationRef): Promise<{ visits: Visit[] }>;
    mine(): Promise<{ publications: PublicationRow[]; countries: CountryRow[] }>;
    find(text: string): Promise<{ countries: CountryRow[]; publications: PublicationRow[] }>;
    ofCountry(alpha3: string, after: string | null): Promise<Page<PublicationRow>>;
    set(ref: PublicationRef, choice: PublicationChoice): Promise<{ choice: PublicationChoice } & Undo>;
    /** The person can no longer undo this hide, so its stories go now. */
    keep(undo: string): Promise<{ ok: true }>;
    /** "Not yet" to "Did you subscribe". */
    notYet(ref: PublicationRef): Promise<{ ok: true }>;
    dropCountry(alpha3: string): Promise<Undo>;
  };
  /** Contract version 2 and later. Saved articles, by article id. */
  library: {
    saved(list: SavedList): Promise<SavedPage>;
    setGroupBy(by: SavedGroupBy): Promise<{ ok: true }>;
    /** Saves an article, or moves it to the other list. */
    save(id: string, list: SavedList): Promise<{ saved: SavedList } & Undo>;
    unsave(id: string): Promise<Undo>;
    export(q: ExportRequest): Promise<ExportFile>;
  };
  /** Contract version 2 and later. */
  activity: {
    /** `country` (alpha-3) keeps only its publications; the other figures stay whole. */
    figures(q?: { country?: string }): Promise<ActivityFigures>;
    /** What was opened in the last 30 days, one entry per article. `day` is YYYY-MM-DD. */
    opened(q: { day?: string; language?: string }): Promise<{ visits: Visit[] }>;
  };
  /** Contract version 2 and later. */
  inbox: {
    list(): Promise<{ offers: Offer[]; notes: Note[] }>;
    read(): Promise<{ ok: true }>;
    remove(id: string): Promise<{ ok: true }>;
    /** `followed` names the story a yes followed. `held`: nothing was changed and nothing failed, the offer is settled. */
    answer(offerId: string, yes: boolean): Promise<{ done: boolean; held?: true; needsAi: boolean; followed: string | null }>;
    /** Puts a fact that ended back. */
    addBack(noteId: string): Promise<{ done: boolean }>;
    plan(): Promise<TuneUp | null>;
    /** `leaveOut`: change ids not to make. `answers`: the option picked per question id. */
    applyPlan(o: { leaveOut: string[]; answers: Record<string, number> }): Promise<{ applied: boolean }>;
    dropPlan(): Promise<{ ok: true }>;
  };
  /** Contract version 2 and later. Which tabs hold something new. `feedSince` is when the person left the Feed, in ms. */
  nav: { dots(feedSince: number | null): Promise<{ feed: boolean; stories: boolean; library: boolean }> };
  /** Contract version 2 and later. The questions of a first setup. `agent`: an AI app is connected, which the pod cannot know. */
  setup: {
    state(o: { agent: boolean }): Promise<SetupState>;
    go(step: SetupStep, o: { agent: boolean }): Promise<SetupState>;
    finish(o: { agent: boolean }): Promise<{ open: 'feed' | 'explore' }>;
  };
  /** Contract version 2 and later. */
  settings: {
    prefs(): Promise<Prefs>;
    setPrefs(change: Partial<Prefs>): Promise<Prefs>;
    notify(): Promise<NotifyView>;
    /** Saved in pod.json; it applies at the next start. */
    setNotify(change: NotifyChange): Promise<{ set: true }>;
    data(): Promise<DataView>;
    /** 50 rows of one table `data` named. */
    table(key: string, after: string | null): Promise<Page<TableRow>>;
    /** `windowNote` is the file's own sentence on the days it covers. */
    exportHistory(windowNote: string): Promise<ExportFile>;
    clear(what: 'profile' | 'history' | 'feed'): Promise<{ ok: true }>;
  };
  /** Contract version 2 and later. */
  commands: {
    /** Runs the batch in order through the client's registered writers and returns the tables after it. */
    run(request: CommandRequest): Promise<CommandsReply>;
  };
  model: {
    /**
     * Sends a chat completion to the pod's own AI endpoint with the pod's key and model. Only the
     * chat fields of the body pass and a `tools` field is refused. The reply streams back as it is.
     */
    chatCompletions(body: unknown, signal?: AbortSignal): Promise<Response>;
  };
  news: {
    /**
     * Sends news queries to the pod's data server. Only the news queries the client uses pass; any
     * other operation, or a batch holding one, answers a NOT_ALLOWED error without a request.
     */
    graphql(body: unknown): Promise<GraphqlReply | GraphqlReply[]>;
  };
  /** Contract version 2 and later. */
  display: {
    /**
     * The tables the Mera News app shows, as plain rows. `hashes`: the hash the caller holds for each table; a
     * table with that same hash comes back without rows. `peer`: the caller's own schema and registry
     * versions; if they differ from the pod's the call fails with code `version_mismatch` and the
     * message says which side is older.
     */
    snapshot(options?: { hashes?: Record<string, string>; peer?: { schemaVersion: number; registry: number } }): Promise<Snapshot>;
    /** The schema and command registry versions this pod runs, without reading any table. */
    versions(): { schemaVersion: number; registry: number };
  };
  /** Contract version 2 and later. */
  events: {
    /**
     * Calls `listener` with no arguments, at most once every two seconds, after any change to what
     * `display.snapshot` serves or to the pick history. Returns a function that stops listening. A
     * listener that throws is logged and does not stop the others.
     */
    on(event: 'changed', listener: () => void): () => void;
    /**
     * @deprecated Never called: the Mera News app no longer pairs with pods. Still accepted, so a
     * version 2 plugin that listens keeps loading; it registers nothing and returns a no-op.
     */
    on(event: 'notify', listener: (picks: PickView[]) => void | Promise<void>): () => void;
  };
}

// --- What a plugin is given and returns ----------------------------------------------------------

export interface Logger {
  debug(message: string, context?: Record<string, unknown>): void;
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

export type PodEvent = 'picks' | 'profile' | 'status';

/** Exactly what a plugin speaking version 1 is given. */
export interface PodServicesV1 {
  profile: Pick<PodServices['profile'], 'get' | 'addFacts' | 'removeFacts' | 'editTopics'>;
  suggestions: PodServices['suggestions'];
  reading: Pick<PodServices['reading'], 'status' | 'set'>;
  model: PodServices['model'];
  news: PodServices['news'];
}

/** What a plugin is given, by the version it named: `ctx.podApi` tells a plugin which it has. */
export type PluginContext =
  | (PluginContextBase & { podApi: 1; services: PodServicesV1 })
  | (PluginContextBase & {
      podApi: 2;
      services: PodServices;
      /** @deprecated Always null: the Mera News app no longer pairs with pods. */
      meraNewsApp: string | null;
    });

interface PluginContextBase {
  /** The plugin's own section of pod.json, as written. */
  config: unknown;
  /** A directory only this plugin writes, inside the pod's data directory. */
  dataDir: string;
  log: Logger;
  /** The token estimate the client uses for its own prompts. */
  estimateTokens(text: string): number;
  /** Reserved for later plugins: not provided by this version of the pod. */
  on?(event: PodEvent, listener: (payload: unknown) => void): () => void;
}

export interface PodPlugin {
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Lines `mera-news-pod check` prints for this plugin, such as its address. */
  describe?(): string[];
}

/** What a plugin module exports as `createPlugin`. Plugins are trusted code with the pod's access. */
export type CreatePlugin = (context: PluginContext) => PodPlugin | Promise<PodPlugin>;

/**
 * What a plugin module exports. `name` is short, lower case, digits and dashes, unique among the
 * pod's plugins; it names the plugin's data directory (`<data>/plugins/<name>`).
 */
export interface PluginModule {
  podApi: PodApiVersion;
  name: string;
  createPlugin: CreatePlugin;
}

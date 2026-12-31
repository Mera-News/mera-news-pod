// One typed sample reply per route, for route tests, page tests and the demo server. Every publication
// here is made up (catalog.ts). `samples()` makes a fresh set, so a test may change what it gets.
// The replies are drawn from a `World`, which the demo (demo-pod.ts) changes as the reader does.
import type {
  ArticleReply, ArticleView, ChatCardView, ChatView, ExploreList, ExploreTab, FactCard, FactFeedLevel, FactPage, FeedbackLevel, FeedbackView, FeedSort, FollowedStoryView,
  Note, Offer, PickArticle, PickLevel, Prefs, ProfileChange, PublicationChoice, PublicationPage, PublicationRow, RelatedPage, RelatedSort, SavedGroupBy, SavedList,
  SavedPage, SetupStep, StoryKeepFor, StoryPage, TuneUp, Visit, Words,
} from 'mera-news-pod/plugin-api';
import type { AiCase, ErrorReply, FeedView, FirstRunStep, Reads, Writes } from '../../src/reply-types';
import { COPIES, COUNTRIES, PUBLISHERS, STORIES, type Publisher, type Story } from './catalog';
import { newsScene, type NewsScene } from './news';
import { CONNECTABLE } from '../../site/lib/agent-lines';

export interface SampleOptions {
  /** `ai`: an AI service is set. `agent`: only an AI app is connected. `none`: neither. */
  case?: AiCase;
  /** A new profile: no facts, no picks, nothing saved. */
  empty?: boolean;
  /** Setup is not finished and stands at this step: what the earlier steps add is there. */
  setup?: SetupStep;
  /** The first run stands here. Before `setup` it is a new install, with nothing in it. */
  firstRun?: FirstRunStep;
  /** A chat with one of every card. */
  chat?: boolean;
  /** Long headlines, names and words, to see where text is cut. */
  long?: boolean;
  /** The state of the news server, `mera` when not given. */
  news?: NewsScene;
  /** What "Fetches" was last set to, for a news server on this computer. */
  every?: number | null;
  /** The publications that server fetches, by their row in the list. */
  rows?: number[];
  /** The picture addresses the articles share between them. */
  pictures?: string[];
}

/** What each route answers: every GET, and the reply of every POST. */
export type Samples = {
  get: Reads;
  post: { [P in keyof Writes]: Writes[P][1] };
  /** The reads the pod refuses in this state of the news server; `get` still holds a sample of each. */
  refused: Partial<Record<keyof Reads, ErrorReply>>;
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
export const SETUP_ORDER: SetupStep[] = ['live', 'trust', 'follow', 'facts', 'feed', 'ending'];
export const setupSteps = (kind: AiCase): SetupStep[] => SETUP_ORDER.filter((s) => (s !== 'feed' || kind === 'ai') && (s !== 'facts' || kind !== 'none'));

export interface Fact {
  id: string;
  statement: string;
  home: boolean;
  /** `about`: the catalog topic whose stories it counts. */
  topics: { id: string; text: string; about?: string }[];
  showLess: { id: string; text: string }[];
  topicsAuto: boolean;
  level: FactFeedLevel;
  startsAt: string | null;
  endsAt: string | null;
  places: { id: string; label: string }[];
  anywhere: boolean;
}
export interface Followed {
  id: string;
  title: string;
  keepFor: StoryKeepFor;
  newCount: number;
  followedAt: string;
  entries: { id: string; copies: string[]; isNew: boolean }[];
}
export interface World {
  kind: AiCase;
  long: boolean;
  now: number;
  pictures: string[];
  facts: Fact[];
  places: ExploreTab[];
  publications: ExploreTab[];
  /** By publication name. */
  choices: Record<string, PublicationChoice>;
  follows: Followed[];
  /** In the order saved. */
  saved: Map<string, SavedList>;
  groupBy: SavedGroupBy;
  opened: Set<string>;
  feedback: Set<string>;
  /** Picks the Feed holds back until it starts over. */
  held: number;
  storyDot: boolean;
  offers: Offer[];
  notes: Note[];
  plan: TuneUp | null;
  changes: ProfileChange[];
  chat: ChatView;
  prefs: Prefs;
  setup: { done: boolean; step: SetupStep };
  firstRun: FirstRunStep;
  /** Starts with the computer; a new install does not yet. */
  atLogin: boolean;
}

export const dayFrom = (now: number, days: number) => new Date(now + days * DAY).toISOString().slice(0, 10);
export const wide = (w: World, s: string) => (w.long ? `${s} and everything that followed from it, in the words of the people who were there and of those who only heard about it a day later` : s);
const named = (w: World, s: string) => (w.long ? `${s} and Surrounding Municipalities Evening Edition` : s);

export const WORLD_TAB: ExploreTab = { id: 'world', kind: 'world', label: 'World', full: 'World', flag: '🌍', removable: false };
export const countryTab = (alpha2: string): ExploreTab => {
  const c = COUNTRIES.find((x) => x.alpha2 === alpha2);
  const name = c?.name ?? alpha2;
  return { id: `country:${alpha2}`, kind: 'country', label: name, full: name, flag: c?.flag ?? '', removable: true };
};
export const townTab = (alpha2: string, city: string): ExploreTab => {
  const c = COUNTRIES.find((x) => x.alpha2 === alpha2);
  return { id: `town:${alpha2}:${city.toLowerCase()}`, kind: 'town', label: city, full: `${city}, ${c?.name ?? alpha2}`, flag: c?.flag ?? '', removable: true };
};
export const publisherOf = (ref: { publisherId?: string | null; name?: string | null }): Publisher | undefined =>
  (Object.values(PUBLISHERS) as Publisher[]).find((p) => (ref.publisherId ? p.publisherId === ref.publisherId : p.name === ref.name));
export const publicationTab = (w: World, p: Publisher): ExploreTab => {
  const c = COUNTRIES.find((x) => x.alpha3 === p.country)!;
  return { id: `pub:${p.publisherId}`, kind: 'publication', label: named(w, p.name), full: `${p.name}, ${c.name}`, flag: c.flag, removable: true, publisherId: p.publisherId!, starred: true };
};

const fact = (id: string, statement: string, over: Partial<Fact> = {}): Fact => ({ id, statement, home: false, topics: [], showLess: [], topicsAuto: true, level: 'low', startsAt: null, endsAt: null, places: [], anywhere: false, ...over });
const topics = (factId: string, list: [string, string][]) => list.map(([text, about], i) => ({ id: `${factId}-t${i + 1}`, text, about }));
const seedFacts = (now: number): Fact[] => [
  fact('f1', 'Lives in Amsterdam', { home: true, places: [{ id: 'NLD', label: 'Netherlands' }], showLess: [{ id: 'l1', text: 'Amsterdam football' }], topics: topics('f1', [['Amsterdam ferries', 'ferry'], ['Amsterdam housing', 'housing'], ['Amsterdam weather warnings', 'weather'], ['Amsterdam night trains', 'transit']]) }),
  fact('f2', 'Cycles to work', { topics: topics('f2', [['Cycle lanes and bike parking', 'cycling'], ['Cycling bridges', 'bridge']]) }),
  fact('f3', 'Goes to Lisbon in spring', { startsAt: dayFrom(now, 20), endsAt: dayFrom(now, 34), topics: topics('f3', [['Lisbon trams', 'transit'], ['Lisbon spring festivals', 'culture']]) }),
  fact('f4', 'Is learning Portuguese'),
];
const seedFollows = (now: number, kind: AiCase): Followed[] => {
  const since = new Date(now - 6 * DAY).toISOString();
  const entry = (id: string, isNew = false) => ({ id, copies: COPIES[id] ?? [], isNew: isNew && kind === 'ai' });
  return [
    { id: 's1', title: 'The harbour bridge', keepFor: '2d', newCount: kind === 'ai' ? 2 : 0, followedAt: since, entries: [entry('a2', true), entry('a24', true), entry('a25')] },
    { id: 's2', title: 'Ferry strike', keepFor: 'always', newCount: 0, followedAt: since, entries: [entry('a26'), entry('a27')] },
    { id: 's3', title: 'Night trains to Lisbon', keepFor: '1w', newCount: 0, followedAt: since, entries: [] },
  ];
};

const feedbackTree = (title: string, publisher: string, about: { id: string; statement: string } | null): FeedbackLevel => {
  const tellMera: FeedbackLevel['rows'][number] = { id: 'tell-mera', icon: 'mera', label: { key: 'feedbackTree.menu.tellMera' }, hint: { key: 'feedbackTree.menu.tellRoot' }, does: 'tellMera' };
  const forFact: FeedbackLevel['rows'] = about
    ? [
        {
          id: 'profile_change', icon: 'edit', label: { text: 'My profile needs a change' },
          opens: { id: 'profile_change', title: { text: `What should change about “${about.statement}”?` }, rows: [{ id: 'less', icon: 'remove', label: { text: 'Show me less for this' }, leaf: 'less' }, { id: 'fact', icon: 'edit-note', label: { text: 'My details are wrong or out of date' }, does: 'openFact', factId: about.id }, tellMera] },
        },
        { id: 'not_about_fact', icon: 'link-off', label: { text: `This story isn’t about “${about.statement}”` }, leaf: 'not_about_fact' },
        {
          id: 'wrong_place', icon: 'location-on', label: { text: 'Wrong place for me' },
          opens: {
            id: 'wrong_place', title: { text: `Where should news for “${about.statement}” come from?` }, note: { text: `This story is from ${publisher}.` },
            rows: [{ id: 'NL', icon: 'location-on', label: { text: 'Netherlands' }, leaf: 'wrong_place' }, { id: 'GLOBAL', icon: 'public', label: { text: 'Any country is fine' }, leaf: 'wrong_place' }, tellMera],
          },
        },
      ]
    : [];
  return {
    id: 'root',
    title: { key: 'feedbackTree.menu.title' },
    rows: [
      ...forFact,
      {
        id: 'publication_issue', icon: 'newspaper', label: { text: `Problem with ${publisher}` },
        opens: { id: 'publication_issue', title: { text: `About ${publisher}` }, rows: [{ id: 'paywalled', icon: 'lock', label: { text: 'I can’t read it, it’s paywalled' }, leaf: 'paywalled' }, { id: 'never', icon: 'block', label: { text: `Never show ${publisher}` }, leaf: 'never', confirm: { title: { text: 'Never show this publication?' }, body: { text: `You won’t see articles from ${publisher} again. You can undo this anytime.` } } }, tellMera] },
      },
      tellMera,
    ],
  };
};

/** The chat every case starts with. */
const shortChat = (w: World): ChatView['messages'] => [
  { id: 'm1', role: 'user', text: 'I started learning the cello', cards: [] },
  {
    id: 'm2', role: 'assistant', text: wide(w, 'Nice. Shall I keep that in your profile?'),
    steps: [
      { id: 'm2-1', kind: 'think', label: { text: 'Thinking about what you said' }, state: 'done' },
      { id: 'm2-2', kind: 'facts', label: { text: 'Looking at your profile' }, state: 'done' },
    ],
    cards: [{ kind: 'facts', id: 'm2-0#1', options: ['Learns the cello', 'Plays the cello'], replaces: null, status: 'pending', saved: [], stale: false }],
  },
  { id: 'm3', role: 'assistant', text: 'You could follow this too.', cards: [{ kind: 'follow', id: 'm3-0', options: [{ label: 'The harbour bridge' }, { label: 'Cycling in Amsterdam' }], status: 'pending' }] },
  { id: 'm4', role: 'assistant', text: '', cards: [{ kind: 'proposal', id: 'm4-0', explanation: 'You skip most sports stories.', expectedEffects: 'Fewer sports stories in your Feed.', actions: [{ type: 'set_topic_weight', delta: -1, topicText: 'sport' }], chooseOne: false, status: 'pending' }] },
];

/** One of every card, the answered forms too. */
function cardChat(w: World): ChatView['messages'] {
  const said = (id: string, text: string): ChatView['messages'][number] => ({ id, role: 'user', text: wide(w, text), cards: [] });
  const mera = (id: string, text: string, ...cards: ChatCardView[]): ChatView['messages'][number] => ({
    id, role: 'assistant', text: text && wide(w, text), cards,
    steps: [{ id: `${id}-1`, kind: 'think', label: { text: 'Thinking about what you said' }, state: 'done' }],
  });
  return [
    said('c1', 'I moved closer to the harbour'),
    mera('c2', 'Saved.', { kind: 'facts', id: 'c2-0', options: ['Lives near the harbour'], replaces: null, status: 'saved', saved: ['Lives near the harbour'], stale: false, factId: 'f1' }, { kind: 'factChange', id: 'c2-1', action: 'saved', statements: ['Lives near the harbour'] }),
    mera('c3', '', { kind: 'factChange', id: 'c3-0', action: 'updated', statements: ['Cycles to work every day'] }, { kind: 'factChange', id: 'c3-1', action: 'deleted', statements: ['Takes the tram'] }, { kind: 'factChange', id: 'c3-2', action: 'deleteKept', statements: ['Has a boat'] }),
    said('c4', 'I am going to Porto in May'),
    mera('c5', 'Is this what you mean?', { kind: 'facts', id: 'c5-0', options: ['Goes to Porto in May', 'Is planning a trip to Portugal'], replaces: { id: 'f3', statement: 'Goes to Lisbon in spring', topicCount: 2, canKeepBoth: true }, status: 'pending', saved: [], stale: false, days: { startsAt: dayFrom(w.now, 120), weekBefore: dayFrom(w.now, 113), endsAt: dayFrom(w.now, 130) } }),
    mera('c6', 'Which part of cycling matters most to you?', { kind: 'choice', id: 'c6-0', question: 'Which part of cycling matters most to you?', options: ['New lanes and road works', 'Bike theft', 'Races'], answered: false, asWritten: true }),
    mera('c7', '', { kind: 'choice', id: 'c7-0', question: 'I read three things in that. Which should I keep?', options: ['Grows vegetables', 'Has an allotment', 'Cooks at home'], answered: false, facts: true }),
    said('c8', 'Forget the ferry things'),
    mera('c9', 'Shall I remove these?', { kind: 'delete', id: 'c9-0', statements: ['Takes the ferry on Fridays'], status: 'pending', stale: false }),
    mera('c10', 'What should I keep an eye on?', { kind: 'follow', id: 'c10-0', options: [{ label: 'The harbour bridge opening' }, { label: 'The new bridge and what it changes' }, { label: 'Cycling in Amsterdam' }], status: 'pending' }),
    mera('c11', '', { kind: 'follow', id: 'c11-0', options: [{ label: 'Ferry strike', outcome: 'already' }, { label: 'Ferry pay talks', outcome: 'following' }, { label: 'Port buses', outcome: 'failed' }], status: 'followed' }),
    mera('c12', '', { kind: 'facts', id: 'c12-0', options: ['Likes rowing'], replaces: null, status: 'skipped', saved: [], stale: false, undo: 'undo-chat-skip' }),
    mera('c13', '', { kind: 'proposal', id: 'c13-0', explanation: 'You open most stories about the harbour.', expectedEffects: 'More harbour stories in your Feed.', actions: [{ type: 'set_topic_weight', delta: 1, topicText: 'the harbour' }], chooseOne: false, status: 'applied', undo: 'undo-chat-apply' }),
    mera('c14', 'I can change this too.', { kind: 'proposal', id: 'c14-0', explanation: 'You skip most sports stories.', expectedEffects: 'Fewer sports stories in your Feed.', actions: [{ type: 'set_topic_weight', delta: -1, topicText: 'sport' }, { type: 'add_suppression', suppressionPattern: 'football' }], chooseOne: true, status: 'pending' }),
  ];
}

export function newWorld(o: SampleOptions = {}): World {
  const kind = o.case ?? 'ai';
  const now = Date.now();
  const firstRun = o.firstRun ?? (o.setup ? 'setup' : 'done');
  // Before setup it is a new install; `setup` then stands at its first step.
  const fresh = firstRun !== 'done' && firstRun !== 'setup';
  const setupAt = o.setup ?? (firstRun === 'done' ? null : 'live');
  const at = setupAt === null ? SETUP_ORDER.length : SETUP_ORDER.indexOf(setupAt);
  const has = (step: SetupStep) => !o.empty && !fresh && at > SETUP_ORDER.indexOf(step);
  const lived = has('ending');
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const w: World = {
    kind, long: !!o.long, now,
    pictures: o.pictures ?? [1, 2, 3, 4, 5].map((n) => `https://pictures.example/${n}.svg`),
    // With no AI at all, setup never asks for facts.
    facts: has('facts') && !(kind === 'none' && setupAt) ? seedFacts(now) : [],
    places: [WORLD_TAB, ...(has('live') ? [countryTab('NL'), townTab('NL', 'Amsterdam')] : [])],
    publications: [],
    choices: has('trust') ? { [PUBLISHERS.lantern.name]: 'preferred', [PUBLISHERS.kade.name]: 'subscribed', 'The Gull Herald': 'hidden' } : {},
    follows: has('follow') ? seedFollows(now, kind) : [],
    saved: new Map(has('facts') ? [['a36', 'archive'], ['a2', 'later'], ['a3', 'later']] : []),
    groupBy: 'newest',
    opened: new Set(has('facts') ? ['a3', 'a2'] : []),
    feedback: new Set(has('facts') && kind === 'ai' ? ['a6'] : []),
    held: 2,
    storyDot: true,
    offers: lived && kind === 'ai' ? [{ id: 'o1', kind: 'duplicate', summary: { text: 'Two facts say the same. Keep one?' }, takesFact: true }] : [],
    notes: lived
      ? [
          { id: 'n1', type: 'fact_ended', unread: true, at: ago(5 * HOUR), title: { text: 'A fact ended' }, body: { text: 'Visits family in Porto' }, opens: { ended: true } },
          ...(kind === 'ai' ? [{ id: 'n2', type: 'optimisation_plan', unread: false, at: ago(3 * DAY), title: { text: 'A tune-up for your profile' }, body: { text: '2 changes to look at' }, opens: { plan: true as const } }] : []),
        ]
      : [],
    plan: lived && kind === 'ai' ? { changes: [{ id: 'c1', text: 'Remove the topic “Amsterdam night trains”' }], questions: [{ id: 'q1', question: 'Do you still follow the ferry strike?', why: 'You have not opened it for two weeks.', conflicts: ['Ferry crews vote on a new offer'], options: [{ text: 'Yes' }, { text: 'No' }], picked: 0 }] } : null,
    changes: lived
      ? [
          { id: 'ch1', at: ago(2 * HOUR), source: 'chat', text: { text: 'Added the fact “Cycles to work”' }, undone: false, canUndo: true },
          { id: 'ch2', at: ago(30 * HOUR), source: 'feedback', text: { text: 'Shows less of “Amsterdam football”' }, undone: true, canUndo: false },
        ]
      : [],
    chat: { conversationId: 'c1', openedOn: { kind: 'page', page: 'feed' }, busy: false, phase: null, terminal: null, canRetry: false, blocked: false, messages: [] },
    prefs: { startupTab: 'feed', autoInsert: true, minimap: true, relatedSort: 'best' },
    setup: { done: setupAt === null, step: setupAt ?? 'ending' },
    firstRun,
    atLogin: !fresh,
  };
  if (has('trust')) w.publications = [publicationTab(w, PUBLISHERS.lantern), publicationTab(w, PUBLISHERS.kade)];
  if (o.chat) w.chat.messages = cardChat(w);
  else if (lived && kind === 'ai') w.chat.messages = shortChat(w);
  return w;
}

// The views: what the pod would answer about this world.

const storyById = new Map(STORIES.map((s) => [s.id, s]));
export const hasArticle = (id: string) => storyById.has(id);
export const copiesOf = (id: string) => COPIES[id] ?? [];
const hidden = (w: World, s: Story) => w.choices[PUBLISHERS[s.pub].name] === 'hidden';

export function view(w: World, id: string): ArticleView {
  const s = storyById.get(id)!;
  const p: Publisher = PUBLISHERS[s.pub];
  const choice = w.choices[p.name];
  return {
    id,
    suggestionId: null,
    title: wide(w, s.title),
    ...(s.en && { titleEn: wide(w, s.en) }),
    lang: p.lang,
    publisher: named(w, p.name),
    publisherId: p.publisherId,
    country: p.country,
    place: s.place,
    url: `https://${p.host}/news/${id}`,
    image: s.pic === null ? null : (w.pictures[s.pic % w.pictures.length] ?? null),
    publishedAt: new Date(w.now - s.minutesAgo * MIN).toISOString(),
    starred: choice === 'preferred' || choice === 'subscribed',
    saved: w.saved.get(id) ?? null,
    opened: w.opened.has(id),
    feedback: w.feedback.has(id),
    storyId: w.follows.find((f) => f.entries.some((e) => e.id === id || e.copies.includes(id)))?.id ?? null,
  };
}

/** The fact that brought the article, when Mera News found it for the reader. Only an AI service rates here. */
export function factFor(w: World, id: string): Fact | null {
  const s = storyById.get(id)!;
  return w.kind === 'ai' && !hidden(w, s) ? (w.facts.find((f) => f.id === s.fact) ?? null) : null;
}

/** The article as a list of the reader's own shows it: rated when Mera News found it, else not read. */
export function pickArticle(w: World, id: string): PickArticle {
  const s = storyById.get(id)!;
  const f = factFor(w, id);
  if (!f) return { ...view(w, id), level: null, note: { state: 'notRead', text: null, facts: [] }, filtered: null };
  const state = s.level ? (s.noteState ?? 'reason') : 'notRead';
  return {
    ...view(w, id),
    suggestionId: id,
    level: s.level ?? null,
    note: { state, text: state === 'reason' ? wide(w, s.why!) : null, facts: state === 'reason' ? [] : [wide(w, f.statement)] },
    filtered: id === 'a4' ? 'Only big stories' : null,
  };
}

const RANK: Record<PickLevel, number> = { emergency: 0, high: 1, medium: 2, low: 3 };
const byNewest = (a: string, b: string) => storyById.get(a)!.minutesAgo - storyById.get(b)!.minutesAgo;
const byPriority = (a: string, b: string) => RANK[storyById.get(a)!.level ?? 'low'] - RANK[storyById.get(b)!.level ?? 'low'] || byNewest(a, b);
/** What Mera News found, for one fact or all: rated (`true`) or not read. */
const found = (w: World, rated: boolean, factId?: string) => STORIES.filter((s) => !!s.level === rated && factFor(w, s.id) && (!factId || s.fact === factId)).map((s) => s.id);

export function feedPage(w: World, session: string, sort: FeedSort, reset: boolean): Writes['/api/feed/'][1] {
  if (!w.facts.length) return { state: 'noProfile', session, reset, rows: [], total: 0, picks: 0, held: 0, newAbove: 0, progress: null, bar: { line: 'count', count: 0 } };
  const picks = found(w, true);
  if (sort !== 'picked') picks.sort(sort === 'newest' ? byNewest : byPriority);
  // Held back until the Feed starts over, so "new stories" brings real ones.
  const waiting = picks.splice(picks.length - Math.min(w.held, picks.length));
  const unread = found(w, false);
  const card = (id: string, i: number, isPick: boolean) => {
    const article = pickArticle(w, id);
    return { kind: 'card' as const, key: id, compact: !isPick || i > 3, isNew: isPick && i < 2, seen: isPick && i > 2, reserveNote: article.note.state === 'writing', moreReports: copiesOf(id).length || null, article };
  };
  return {
    state: 'ready',
    session,
    reset,
    rows: [...picks.map((id, i) => card(id, i, true)), ...(unread.length ? [{ kind: 'divider' as const, count: unread.length }, ...unread.map((id, i) => card(id, i, false))] : [])],
    total: picks.length + unread.length,
    picks: picks.length,
    held: waiting.length,
    newAbove: 0,
    progress: null,
    bar: { line: 'count', count: picks.length },
  };
}

export function articleReply(w: World, id: string): ArticleReply {
  return factFor(w, id) ? { kind: 'pick', article: pickArticle(w, id), moreReports: copiesOf(id).map((c) => view(w, c)) } : { kind: 'plain', article: view(w, id) };
}
export const visitsOf = (w: World, id: string) => {
  const a = view(w, id);
  return { publication: a.publisher, count: history(w, { publisherId: a.publisherId, name: a.publisher }).length };
};

/** The article's own related coverage: the rest of its topic, without the reports the card already counts. */
export function related(w: World, id: string, sort: RelatedSort = 'best'): RelatedPage {
  const topic = storyById.get(id)!.topic;
  const copies = copiesOf(id);
  const ids = STORIES.filter((s) => s.topic === topic && s.id !== id && !copies.includes(s.id) && !hidden(w, s)).map((s) => s.id);
  if (sort !== 'best') ids.sort(sort === 'newest' ? byNewest : (a, b) => byNewest(b, a));
  const subscribed = ids.find((i) => w.choices[PUBLISHERS[storyById.get(i)!.pub].name] === 'subscribed') ?? null;
  return { items: ids.filter((i) => i !== subscribed).map((i) => view(w, i)), cursor: null, restarted: false, subscribed: subscribed ? view(w, subscribed) : null, count: ids.length + copies.length };
}

export function feedbackView(w: World, id: string): FeedbackView {
  const a = view(w, id);
  const f = factFor(w, id);
  const title = a.titleEn ?? a.title;
  return { title, because: f?.statement ?? null, root: feedbackTree(title, a.publisher, f && { id: f.id, statement: f.statement }), answers: [] };
}

export function factCard(w: World, f: Fact): FactCard {
  const rated = found(w, true, f.id);
  const unread = found(w, false, f.id);
  const all = [...rated, ...unread];
  const level = (l: PickLevel) => rated.filter((id) => storyById.get(id)!.level === l).length;
  const newest = all.length ? view(w, [...all].sort(byNewest)[0]!).publishedAt : null;
  const step: FactCard['step'] = w.kind !== 'ai' ? 'noTopics' : !f.topics.length ? 'finding' : all.length ? null : 'fetching';
  return {
    id: f.id,
    title: wide(w, f.statement),
    statement: wide(w, f.statement),
    topics: w.kind === 'ai' ? f.topics.length : 0,
    stats: all.length ? { high: level('emergency') + level('high'), medium: level('medium'), low: level('low'), unread: unread.length, waiting: rated.filter((id) => storyById.get(id)!.noteState === 'writing').length, newestAt: newest, lastNewAt: newest } : null,
    step,
    work: w.kind !== 'ai' ? null : f.id === 'f2' && all.length ? { kind: 'reading', share: 0.4 } : step === 'finding' || step === 'fetching' ? { kind: step, share: null } : null,
    startsAt: f.startsAt,
    endsAt: f.endsAt,
    level: f.level,
    home: f.home,
  };
}

export function factTopics(w: World, f: Fact) {
  return w.kind === 'ai' ? f.topics.map((t) => ({ id: t.id, text: t.text, stories: [...found(w, true, f.id), ...found(w, false, f.id)].filter((id) => storyById.get(id)!.topic === t.about).length })) : [];
}

export function topicArticles(w: World, f: Fact, topicId: string): { topic: string; articles: PickArticle[] } {
  const topic = f.topics.find((t) => t.id === topicId);
  return { topic: topic?.text ?? '', articles: found(w, true, f.id).filter((id) => storyById.get(id)!.topic === topic?.about).map((id) => pickArticle(w, id)) };
}

export function factPage(w: World, f: Fact, sort: 'priority' | 'newest' = 'priority'): FactPage {
  const ids = [...found(w, true, f.id), ...found(w, false, f.id)].sort(sort === 'newest' ? byNewest : byPriority);
  const articles = ids.map((id) => pickArticle(w, id));
  const after = w.facts[w.facts.findIndex((x) => x.id === f.id) + 1];
  return {
    card: factCard(w, f),
    articles,
    addedAt: Object.fromEntries(articles.map((a) => [a.id, a.publishedAt!])),
    discarded: f.id === 'f1' && ids.length ? [{ ...pickArticle(w, 'a28'), suggestionId: 'a28', note: { state: 'discarded', text: 'It is about a ferry somewhere else.', facts: [] } }] : [],
    topics: factTopics(w, f),
    showLess: f.showLess,
    topicsAuto: f.topicsAuto,
    canSuggest: w.kind === 'ai',
    askRemoval: false,
    places: f.places,
    anywhere: f.anywhere,
    weekBefore: f.startsAt && dayFrom(Date.parse(f.startsAt), -7),
    next: after ? { id: after.id, statement: after.statement } : null,
  };
}

export function exploreList(w: World, id: string, sort: 'headlines' | 'latest'): ExploreList {
  const [kind, a, b] = id.split(':');
  const alpha3 = COUNTRIES.find((c) => c.alpha2 === a)?.alpha3;
  const match: (s: Story) => boolean =
    kind === 'country' ? (s) => PUBLISHERS[s.pub].country === alpha3
    : kind === 'town' ? (s) => s.place?.toLowerCase() === b
    : kind === 'pub' ? (s) => PUBLISHERS[s.pub].publisherId === a
    // World: one headline of each event, the newest part of the catalog first.
    : (s) => s.minutesAgo > 700 || !!s.en;
  const ids = STORIES.filter((s) => match(s) && !hidden(w, s)).map((s) => s.id);
  if (sort === 'latest') ids.sort(byNewest);
  return { items: ids.map((i, n) => ({ ...view(w, i), sources: kind !== 'pub' && n % 3 === 0 ? 12 - (n % 9) : null })), cursor: null, state: 'ok', sortable: true, hours: 24 };
}

export function searchArticles(w: World, text: string): ArticleView[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return STORIES.filter((s) => !hidden(w, s) && words.every((word) => `${s.title} ${s.en ?? ''} ${s.place ?? ''}`.toLowerCase().includes(word))).map((s) => view(w, s.id));
}

export function publicationRow(w: World, ref: { publisherId?: string | null; name?: string | null }): PublicationRow {
  const p = publisherOf(ref);
  const name = p?.name ?? ref.name ?? '';
  const c = COUNTRIES.find((x) => x.alpha3 === p?.country);
  return { publisherId: p?.publisherId ?? null, name, country: p?.country ?? null, countryName: c?.name ?? null, flag: c?.flag ?? '', choice: w.choices[name] ?? 'none', canSubscribe: !!p?.publisherId, fromCountry: null };
}
export function publicationPage(w: World, ref: { publisherId?: string | null; name?: string | null }): PublicationPage {
  const row = publicationRow(w, ref);
  const p = publisherOf(ref);
  return {
    ...row, shownName: named(w, row.name), known: !!p, official: null, homepage: p ? `https://${p.host}/` : null, languages: p ? [p.lang] : [], categories: p ? ['General'] : [], score: p ? 82 : null,
    subscribeUrl: p?.publisherId ? `https://${p.host}/subscribe` : null, opened30: history(w, row).length, askSubscribed: false,
  };
}
export const publicationArticles = (w: World, publisherId: string) => ({ ...exploreList(w, `pub:${publisherId}`, 'latest'), sortable: true });

/** What the reader opened, newest first. */
export const visits = (w: World): Visit[] => [...w.opened].reverse().map((id, i) => ({ article: view(w, id), at: new Date(w.now - (3 + 23 * i) * HOUR).toISOString() }));
export const history = (w: World, ref: { publisherId?: string | null; name?: string | null }) => visits(w).filter((v) => (ref.publisherId ? v.article.publisherId === ref.publisherId : publisherOf({ publisherId: v.article.publisherId, name: v.article.publisher })?.name === ref.name));

export function storyView(w: World, f: Followed): FollowedStoryView {
  const first = f.entries[0] && view(w, f.entries[0].id);
  return {
    id: f.id,
    title: wide(w, f.title),
    titleIsAi: true,
    newCount: f.newCount,
    articles: f.entries.length,
    latest: first ? { id: first.id, title: first.title, ...(first.titleEn && { titleEn: first.titleEn }), lang: first.lang, publisher: first.publisher, country: first.country!, url: first.url, image: first.image, publishedAt: first.publishedAt } : null,
    updatedAt: first?.publishedAt ?? f.followedAt,
    followedAt: f.followedAt,
    status: 'active',
    keepFor: f.keepFor,
    gaps: [],
  };
}
export const storyPage = (w: World, f: Followed): StoryPage => ({
  story: storyView(w, f),
  grows: w.kind === 'ai',
  entries: f.entries.map((e) => ({ article: view(w, e.id), copies: e.copies.map((c) => view(w, c)), isNew: e.isNew })),
  articles: f.entries.length,
});

export function savedPage(w: World, list: SavedList): SavedPage {
  const ids = [...w.saved].filter(([, l]) => l === list).map(([id]) => id).reverse();
  const title = (id: string): Words | null => {
    if (w.groupBy === 'newest') return null;
    if (w.groupBy === 'facts') return factFor(w, id) ? { text: factFor(w, id)!.statement } : { key: 'library.saved.groupOther' };
    const level = factFor(w, id) && storyById.get(id)!.level;
    return { key: level ? `relevance.a11y${level[0]!.toUpperCase()}${level.slice(1)}` : 'library.saved.groupNoPriority' };
  };
  const groups: SavedPage['groups'] = [];
  for (const id of ids) {
    const t = title(id);
    let group = groups.find((g) => JSON.stringify(g.title) === JSON.stringify(t));
    if (!group) groups.push((group = { title: t, articles: [] }));
    group.articles.push(pickArticle(w, id));
  }
  return { groupBy: w.groupBy, groups, total: ids.length };
}

export const exploreTabs = (w: World) => ({ places: w.places, publications: w.publications });
export function myPublications(w: World): Reads['/api/publications/'] {
  const publications = Object.entries(w.choices).filter(([, c]) => c !== 'none').map(([name]) => {
    const row = publicationRow(w, { name });
    return { ...row, name: named(w, row.name) };
  });
  return { publications, countries: COUNTRIES.filter((c) => publications.some((p) => p.country === c.alpha3)).map(({ alpha3, name, flag }) => ({ alpha3, name, flag })) };
}

export function samples(options: SampleOptions = {}, w: World = newWorld(options)): Samples {
  const { long = false } = options;
  const { kind, now } = w;
  const ai = kind === 'ai';
  const news = newsScene(options.news ?? 'mera', { ai, long, every: options.every, rows: options.rows });
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const day = (days: number) => dayFrom(now, days);
  const some = <T,>(list: T[]): T[] => (w.opened.size ? list : []);

  const ownFeed = (over: Partial<FeedView>): FeedView => ({ id: 'w1', url: 'https://harbour-lantern.example/rss', name: named(w, 'The Harbour Lantern'), publisherId: 'p1', countryCode: 'GBR', languageCode: 'en', status: 'ok', reason: null, lastSuccessAt: ago(9 * MIN), lastFetchAt: ago(9 * MIN), articles: 42, ...over });
  const checked: Writes['/api/news-source/check/'][1] = { state: 'ok', at: ago(0), lastArticleAt: ago(12 * MIN), articles24h: 1240 };
  const digest = { times: ['08:00'], everyMinutes: null, assistant: true };
  const keepRunning = { app: true as const, available: 'yes', on: w.atLogin, broken: false, node: { path: '/Users/reader/.mera-news/node', version: '24.9.0' }, oldNode: null, minNode: '22.13', install: null, download: 'https://nodejs.org/en/download', copiesKey: false, log: '/Users/reader/.mera-news/logs/mera-news.log' };
  const setupState: Reads['/api/setup/'] = {
    done: w.setup.done,
    step: w.setup.step,
    steps: setupSteps(kind),
    added: { live: w.places.length - 1, trust: w.publications.length, follow: w.follows.length, facts: w.facts.length },
    ai,
    agent: kind === 'agent',
  };
  const picks = found(w, true);
  const status: Reads['/api/status/'] = {
    reading: ai ? 'on' : 'paused',
    everyMinutes: 15,
    readingNow: false,
    firstReadDone: picks.length > 0,
    lastRunAt: w.facts.length ? ago(6 * MIN) : null,
    nextReadAt: ai ? new Date(now + 9 * MIN).toISOString() : null,
    unscored: 0,
    counts: { facts: w.facts.length, topics: ai ? w.facts.reduce((n, f) => n + f.topics.length, 0) : 0, topicsPending: 0, picks: picks.length },
    problems: ai ? [] : [{ code: 'no_ai_service', who: 'person', fix: 'Set an AI service in Settings.' }],
    limits: [],
    ai: ai ? { host: 'ai.example', model: 'large-model', relevanceModel: 'small-model', reasons: true } : null,
    ...news.status,
    agent: kind === 'agent',
    version: '0.5.0',
    firstRun: { step: w.firstRun, setup: { done: w.setup.done, step: w.setup.step } },
  };

  // A sample of each, also where this world has none.
  const facts = w.facts.length ? w.facts : seedFacts(now);
  const follows = w.follows.length ? w.follows : seedFollows(now, kind);
  const tabs = exploreTabs(w);
  const factPageSample = factPage(w, facts[0]!);
  const feedPageSample = feedPage(w, 'feed-sample', 'picked', true);
  const opened = visits(w);
  const topicsSample = { status: 'done' as const, topics: facts[0]!.topics.map(({ id, text }) => ({ id, text })) };
  const publications = myPublications(w).publications;
  const yours = publications.length ? myPublications(w).countries.map(({ alpha3, name, flag }) => ({ code: alpha3, name, flag })) : [];
  const newsList = { items: ['a23', 'a2', 'a4', 'a31'].map((id) => view(w, id)), cursor: null };
  const file = { name: 'mera-news.md', text: '# Saved articles\n' };
  const found2 = ['lantern', 'kade'].map((k) => publicationRow(w, PUBLISHERS[k as 'lantern' | 'kade']));

  return {
    refused: news.refused,
    get: {
      '/api/status/': status,
      '/api/nav/': { feed: picks.length > 0, stories: w.storyDot && w.follows.some((f) => f.newCount > 0), library: false },
      '/api/feed/counts/': { published: 184_230, analysed: ai && w.facts.length ? 412 : 0, relevant: picks.length, read: w.opened.size, lastRunAt: status.lastRunAt, problem: null },
      '/api/article/': articleReply(w, 'a2'),
      '/api/article/visits/': { publication: view(w, 'a2').publisher, count: 3 },
      '/api/article/related/': related(w, 'a2'),
      '/api/feedback/': feedbackView(w, 'a2'),
      '/api/facts/': { facts: w.facts.map((f) => factCard(w, f)) },
      '/api/fact/': factPageSample,
      '/api/fact/topic/': topicArticles(w, facts[0]!, facts[0]!.topics[0]?.id ?? ''),
      '/api/onboarding/topics/': topicsSample,
      '/api/changes/': { changes: w.changes },
      '/api/explore/': tabs,
      '/api/countries/': { yours, all: COUNTRIES.map(({ alpha3, name, flag }) => ({ code: alpha3, name, flag })) },
      '/api/publication/': publicationPage(w, PUBLISHERS.lantern),
      '/api/publication/articles/': publicationArticles(w, 'p1'),
      '/api/publication/history/': { visits: history(w, PUBLISHERS.lantern) },
      '/api/publications/': myPublications(w),
      '/api/followed/': { stories: w.follows.map((f) => storyView(w, f)) },
      '/api/followed/story/': storyPage(w, follows[0]!),
      '/api/followed/ideas/': { rows: ai ? [{ label: 'The harbour bridge', search: 'harbour bridge' }, { label: 'Night trains', search: 'night trains' }] : [] },
      '/api/onboarding/news/': {
        groups: follows.filter((f) => f.entries.length).map((f) => ({
          key: `follow:${f.id}`, kind: 'follow' as const, storyId: f.id, status: 'ready' as const, createdAt: now,
          cards: f.entries.slice(0, 3).map((e) => view(w, e.id)).map((a) => ({ key: a.id, kind: 'row' as const, title: a.title, titleEn: a.titleEn, link: a.url!, publisher: a.publisher, publishedAt: a.publishedAt!, image: a.image ?? undefined, language: a.lang })),
        })),
      },
      '/api/followed/trending/': { rows: ai ? [{ label: 'Ferry strike', search: 'ferry strike' }] : [], settled: true },
      '/api/library/': savedPage(w, 'later'),
      '/api/activity/': {
        cards: some(['publications', 'languages', 'days', 'opened', 'fresh', 'now', 'top'] as Reads['/api/activity/']['cards']),
        publications: some([
          { name: PUBLISHERS.lantern.name, country: 'GBR', publisherId: 'p1', visits: 9, lastAt: ago(3 * HOUR), daysAgo: 0 },
          { name: PUBLISHERS.kade.name, country: 'NLD', publisherId: 'p2', visits: 4, lastAt: ago(26 * HOUR), daysAgo: 1 },
        ]),
        countries: some([{ alpha3: 'GBR', publications: 1, articles: 9 }, { alpha3: 'NLD', publications: 1, articles: 4 }]),
        languages: some([{ code: 'en', articles: 9, share: 0.69 }, { code: 'nl', articles: 4, share: 0.31 }]),
        days: Array.from({ length: 30 }, (_, i) => ({ day: day(i - 29), count: w.opened.size ? (i * 7) % 4 : 0, weekday: new Date(`${day(i - 29)}T00:00:00Z`).getUTCDay() })),
        daysRead: w.opened.size ? 22 : 0,
        opened: w.opened.size ? 13 : 0,
        fresh: { medianHours: w.opened.size ? 5 : null, bands: w.opened.size ? [6, 4, 2, 1] : [0, 0, 0, 0], sampled: w.opened.size ? 13 : 0, total: w.opened.size ? 13 : 0 },
        now: { saved: w.saved.size, following: w.follows.length },
      },
      '/api/activity/opened/': { visits: opened },
      '/api/inbox/': { offers: w.offers, notes: w.notes },
      '/api/inbox/plan/': w.plan,
      '/api/setup/': setupState,
      '/api/prefs/': w.prefs,
      '/api/notify/': { ntfy: { on: true, saved: true, host: 'ntfy.example' }, webhook: { on: false, saved: false, host: null } },
      '/api/data/': { bytes: 48_300_000, freeBytes: 210_000_000_000, rows: [{ key: 'facts', count: w.facts.length }, { key: 'article_suggestions', count: w.facts.length ? 412 : 0 }] },
      '/api/data/table/': { items: w.facts.map((f) => ({ id: f.id, statement: f.statement, created_at: now - 6 * DAY })), cursor: null },
      '/api/chat/': w.chat,
      '/api/digest/': digest,
      '/api/ai/providers/': {
        providers: [
          { id: 'cloud', name: 'Example Cloud', baseUrl: 'https://ai.example/v1', chatModel: 'large-model', relevanceModel: 'small-model', listsModels: true, keyUrl: 'https://ai.example/keys', termsUrl: 'https://ai.example/terms', pricingUrl: 'https://ai.example/prices', setupUrl: null, local: null },
          { id: 'local', name: 'Example Local', baseUrl: 'http://127.0.0.1:11434/v1', chatModel: 'local-model', relevanceModel: 'local-model', listsModels: true, keyUrl: null, termsUrl: null, pricingUrl: null, setupUrl: 'https://local-ai.example/download', local: true },
          { id: 'other', name: 'Other', baseUrl: null, chatModel: null, relevanceModel: null, listsModels: true, keyUrl: null, termsUrl: null, pricingUrl: null, setupUrl: null, local: null },
        ],
      },
      '/api/ai/detect/': { machine: { memoryGb: 16, freeDiskGb: 210, canRunLocal: false, platform: 'darwin', arch: 'arm64' }, local: [{ id: 'local', name: 'Example Local', running: kind === 'none', models: kind === 'none' ? ['local-model'] : [] }] },
      '/api/agent/': { command: '/Users/reader/.mera-news/mera-news', args: ['mcp'], platform: 'darwin', mcpUrl: 'http://127.0.0.1:8787/mcp', mcpb: 'https://github.com/Mera-News/mera-news-pod/releases/latest/download/mera-news.mcpb' },
      // With neither, this computer has something to connect.
      '/api/agent/apps/': { apps: kind === 'none' ? Object.keys(CONNECTABLE).slice(0, 2) : [] },
      '/api/keep-running/': keepRunning,
      '/api/update/': { supervised: true, version: '0.5.0', latest: null, failed: null },
      ...news.get,
    },
    post: {
      '/api/undo/': { ok: true },
      '/api/feed/': feedPageSample,
      '/api/feed/seen/': { ok: true },
      '/api/feed/refresh/': { started: true },
      '/api/article/opened/': { ok: true },
      '/api/article/visited/': { ok: true },
      '/api/feedback/answer/': { said: { text: 'Less for this' }, cause: 'config' },
      '/api/feedback/close/': { changed: 1, mistakes: 0, undo: 'undo-sample' },
      '/api/facts/': { result: 'added' },
      '/api/facts/remove/': { removed: true },
      '/api/topics/': { saved: true, notRemoved: 0 },
      '/api/fact/read/': {
        cardId: 'card-1',
        options: ['Learns the cello', 'Plays the cello'],
        roles: [{ landing: false, skillId: 'facts/hobby', asTyped: false }, { landing: false, skillId: null, asTyped: true }],
        topSkillId: 'facts/hobby',
        plans: [0, 1].map(() => ({ questionnaireAttribute: null, skillId: 'facts/hobby', isReplace: false, acceptBlocked: false, canKeepBoth: true, keepBothOffered: false })),
        replaces: null,
        ask: null,
        days: { startsAt: null, weekBefore: null, endsAt: null },
      },
      '/api/fact/add/': { outcome: 'added', factId: 'f1', statement: 'Lives in Amsterdam' },
      '/api/fact/edit/': factPageSample,
      '/api/onboarding/topics/remove/': { removed: true },
      '/api/onboarding/topics/undo/': { undone: true },
      '/api/onboarding/topics/more/': { added: 2 },
      '/api/onboarding/topics/retry/': { retrying: true },
      '/api/changes/undo/': { ok: true },
      '/api/explore/add/': { ...tabs, side: 'places', open: tabs.places.length - 1 },
      '/api/explore/remove/': { ...tabs, undo: 'undo-sample' },
      '/api/explore/order/': tabs,
      '/api/explore/list/': exploreList(w, 'world', 'headlines'),
      '/api/explore/find-place/': {
        countries: [{ alpha2: 'NL', name: 'Netherlands', flag: '🇳🇱', open: w.places.length > 1 ? 1 : null }],
        towns: [{ place: { countryCode: 'NL', region: 'North Holland', city: 'Amsterdam', normalized: 'amsterdam' }, name: 'Amsterdam', region: 'North Holland', country: 'Netherlands', open: w.places.length > 2 ? 2 : null }],
        towned: true,
      },
      '/api/explore/find-publication/': { publications: found2.map((p, i) => ({ publisherId: p.publisherId!, name: p.name, country: p.country, countryName: p.countryName, open: w.publications.length ? i : null })) },
      '/api/search/': newsList,
      '/api/publications/find/': { countries: myPublications(w).countries, publications },
      '/api/publications/country/': { items: found2, cursor: null },
      '/api/publications/set/': { choice: 'preferred', undo: 'undo-sample' },
      '/api/publications/keep/': { ok: true },
      '/api/publications/not-yet/': { ok: true },
      '/api/publications/drop-country/': { undo: 'undo-sample' },
      '/api/followed/options/': { options: [{ label: 'Harbour bridge', search: 'harbour bridge', own: true }, { label: 'Harbour bridge opening', search: 'harbour bridge opening' }] },
      '/api/followed/follow/': { id: 's1', state: 'followed', hint: 'Following this story.' },
      '/api/followed/unfollow/': { removed: true },
      '/api/followed/remove/': { removed: true },
      '/api/followed/keep/': { keepFor: '1w' },
      '/api/followed/seen/': { ok: true },
      '/api/library/group/': { ok: true },
      '/api/library/save/': { saved: 'later', undo: 'undo-sample' },
      '/api/library/unsave/': { undo: 'undo-sample' },
      '/api/library/export/': file,
      '/api/inbox/read/': { ok: true },
      '/api/inbox/remove/': { ok: true },
      '/api/inbox/answer/': { done: true, needsAi: false, followed: null },
      '/api/inbox/add-back/': { done: true },
      '/api/inbox/plan/': { applied: true },
      '/api/first-run/': { step: 'setup' },
      '/api/setup/go/': setupState,
      '/api/setup/finish/': { open: kind === 'none' ? 'explore' : 'feed' },
      '/api/prefs/': w.prefs,
      '/api/reading/': status,
      '/api/reading/now/': { result: 'ran' },
      '/api/notify/': { set: true, restart: 'now' },
      '/api/data/export/': { ...file, name: 'reading-history.json' },
      '/api/data/clear/': { ok: true },
      '/api/ai/': { set: true },
      '/api/ai/models/': { models: ['large-model', 'small-model'] },
      '/api/ai/reasons/': { set: true },
      '/api/ai/remove/': { set: true },
      '/api/digest/': digest,
      '/api/chat/open/': w.chat,
      '/api/chat/send/': { accepted: true, view: w.chat },
      '/api/chat/stop/': w.chat,
      '/api/chat/retry/': w.chat,
      '/api/chat/new/': { ...w.chat, messages: [] },
      '/api/chat/older/': { messages: [{ id: 'm0', role: 'user', text: 'What is new in my town?', earlier: true, cards: [] }], more: false, cursor: null },
      '/api/chat/act/': w.chat,
      '/api/agent/connect/': { connected: true },
      '/api/agent/token/': { token: 'sample-token' },
      '/api/keep-running/': keepRunning,
      '/api/sign-out/': { signedOut: true },
      '/api/update/': { updating: true },
      '/api/remove/': { removing: true },
      '/api/news-source/': { set: true, restart: 'now', check: checked },
      '/api/news-source/check/': checked,
      '/api/news-source/forget/': { ok: true },
      '/api/news-server/download/': { ...news.server, state: 'downloading', doneBytes: 0 },
      '/api/news-server/cancel/': news.server,
      '/api/news-server/remove/': news.server,
      '/api/news-server/settings/': news.server,
      '/api/news-server/restart/': { ...news.server, doing: 'restarting' },
      '/api/news-server/delete-old/': { ...news.server, doing: 'deleting' },
      '/api/sources/add/': { feed: ownFeed({ id: 'w3', url: 'https://quay-notes.example/rss', status: 'not_fetched', lastSuccessAt: null, lastFetchAt: null, articles: 0 }) },
      '/api/sources/change/': { added: 20, removed: 0 },
      '/api/sources/fetch/': { queued: true, running: false },
    },
  };
}

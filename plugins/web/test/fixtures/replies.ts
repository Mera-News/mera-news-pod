// One typed sample reply per route, for route tests, page tests and the demo server. Every publication
// here is made up. `samples()` makes a fresh set, so a test may change what it gets.
import type { ArticleView, ChatView, FactCard, FeedbackLevel, FollowedStoryView, PickArticle, PublicationRow } from 'mera-news-pod/plugin-api';
import type { ErrorReply, FeedView, Reads, AiCase, Writes } from '../../src/reply-types';
import { newsScene, type NewsScene } from './news';

export interface SampleOptions {
  /** `ai`: an AI service is set. `agent`: only an AI app is connected. `none`: neither. */
  case?: AiCase;
  /** A new profile: no facts, no picks, nothing saved. */
  empty?: boolean;
  /** Setup is not finished. */
  setup?: boolean;
  /** Long headlines, names and words, to see where text is cut. */
  long?: boolean;
  /** The state of the news server, `mera` when not given. */
  news?: NewsScene;
  /** What "Fetches" was last set to, for a news server on this computer. */
  every?: number | null;
  /** The picture every article shows. */
  image?: string;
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

export function samples(options: SampleOptions = {}): Samples {
  const { empty = false, setup = false, long = false, image = 'https://harbour-lantern.example/picture.jpg' } = options;
  const kind = options.case ?? 'ai';
  const news = newsScene(options.news ?? 'mera', { ai: kind === 'ai', long, every: options.every });
  const now = Date.now();
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const day = (days: number) => new Date(now + days * DAY).toISOString().slice(0, 10);
  const wide = (s: string) => (long ? `${s} and everything that followed from it, in the words of the people who were there and of those who only heard about it a day later` : s);
  const names = (s: string) => (long ? `${s} and Surrounding Municipalities Evening Edition` : s);
  const some = <T,>(list: T[]): T[] => (empty ? [] : list);

  const article = (n: number, over: Partial<ArticleView> = {}): ArticleView => ({
    id: `a${n}`,
    suggestionId: null,
    title: wide(`The harbour bridge opens to cyclists, part ${n}`),
    lang: 'en',
    publisher: names('The Harbour Lantern'),
    publisherId: 'p1',
    country: 'GBR',
    place: null,
    url: `https://harbour-lantern.example/news/${n}`,
    image,
    publishedAt: ago(n * 40 * MIN),
    starred: false,
    saved: null,
    opened: false,
    feedback: false,
    storyId: null,
    ...over,
  });
  const pick = (n: number, over: Partial<PickArticle> = {}): PickArticle => ({
    ...article(n),
    suggestionId: `a${n}`,
    level: 'medium',
    note: { state: 'reason', text: wide('You cycle to work, and this is the route you take over the river.'), facts: [] },
    filtered: null,
    ...over,
  });

  const dutch = { title: wide('Fietsbrug over de haven gaat eindelijk open'), titleEn: wide('Bicycle bridge across the harbour finally opens'), lang: 'nl', publisher: names('Het Kadeblad'), publisherId: 'p2', country: 'NLD', place: 'Amsterdam' };
  const arabic = { title: 'افتتاح جسر الدراجات فوق الميناء', titleEn: 'Harbour bicycle bridge opens', lang: 'ar', publisher: 'صحيفة المرسى', publisherId: 'p3', country: 'EGY', place: 'Cairo' };
  const bare = { image: null, publisherId: null, publisher: 'Quay Notes' };

  const picks: PickArticle[] = [
    pick(1, { level: 'emergency', starred: true }),
    pick(2, { ...dutch, level: 'high', storyId: 's1' }),
    pick(3, { ...bare, level: 'high', opened: true, saved: 'later' }),
    pick(4, { ...arabic, level: 'medium', filtered: 'Only big stories' }),
    pick(5, { note: { state: 'writing', text: null, facts: ['Cycles to work'] } }),
    pick(6, { level: 'low', feedback: true }),
    pick(7, { level: 'low', note: { state: 'failed', text: null, facts: ['Lives in Amsterdam'] } }),
  ];
  const unread = [8, 9, 10].map((n) => pick(n, { ...bare, level: null, note: { state: 'notRead', text: null, facts: ['Lives in Amsterdam'] } }));

  const factCard = (over: Partial<FactCard>): FactCard => ({
    id: 'f1',
    title: 'Lives in Amsterdam',
    statement: 'Lives in Amsterdam',
    topics: 6,
    stats: { high: 2, medium: 5, low: 3, unread: 4, waiting: 0, newestAt: ago(25 * MIN), lastNewAt: ago(25 * MIN) },
    step: null,
    work: null,
    startsAt: null,
    endsAt: null,
    level: 'low',
    home: false,
    ...over,
  });
  const facts: FactCard[] = [
    factCard({ home: true }),
    factCard({ id: 'f2', title: wide('Cycles to work'), statement: wide('Cycles to work'), stats: { high: 1, medium: 2, low: 0, unread: 3, waiting: 2, newestAt: ago(2 * HOUR), lastNewAt: ago(2 * HOUR) }, work: { kind: 'reading', share: 0.4 } }),
    factCard({ id: 'f3', title: 'Goes to Lisbon in spring', statement: 'Goes to Lisbon in spring', topics: 0, stats: null, step: kind === 'ai' ? 'finding' : 'noTopics', work: kind === 'ai' ? { kind: 'finding', share: null } : null, startsAt: day(20), endsAt: day(34) }),
  ];

  const story = (over: Partial<FollowedStoryView> = {}): FollowedStoryView => ({
    id: 's1',
    title: wide('The harbour bridge'),
    titleIsAi: true,
    newCount: 3,
    articles: 5,
    latest: { id: 'a2', title: dutch.title, titleEn: dutch.titleEn, lang: 'nl', publisher: dutch.publisher, country: 'NLD', url: 'https://kadeblad.example/2', image, publishedAt: ago(80 * MIN) },
    updatedAt: ago(80 * MIN),
    followedAt: ago(6 * DAY),
    status: 'active',
    keepFor: '2d',
    gaps: [],
    ...over,
  });

  const publication = (over: Partial<PublicationRow> = {}): PublicationRow => ({ publisherId: 'p1', name: names('The Harbour Lantern'), country: 'GBR', countryName: 'United Kingdom', flag: '🇬🇧', choice: 'preferred', canSubscribe: true, fromCountry: null, ...over });
  const publications = [
    publication(),
    publication({ publisherId: 'p2', name: names('Het Kadeblad'), country: 'NLD', countryName: 'Netherlands', flag: '🇳🇱', choice: 'subscribed' }),
    publication({ publisherId: null, name: 'Quay Notes', country: null, countryName: null, flag: '', choice: 'hidden', canSubscribe: false }),
  ];
  const countries = [
    { alpha3: 'NLD', name: 'Netherlands', flag: '🇳🇱' },
    { alpha3: 'GBR', name: 'United Kingdom', flag: '🇬🇧' },
  ];
  const world = { id: 'world', kind: 'world' as const, label: 'World', full: 'World', flag: '🌍', removable: false };
  const tabs: Reads['/api/explore/'] = {
    places: [
      world,
      ...some([
        { id: 'country:NL', kind: 'country' as const, label: 'Netherlands', full: 'Netherlands', flag: '🇳🇱', removable: true },
        { id: 'town:NL:amsterdam', kind: 'town' as const, label: 'Amsterdam', full: 'Amsterdam, Netherlands', flag: '🇳🇱', removable: true },
      ]),
    ],
    publications: some([
      { id: 'pub:p1', kind: 'publication' as const, label: names('The Harbour Lantern'), full: 'The Harbour Lantern, United Kingdom', flag: '🇬🇧', removable: true, publisherId: 'p1', starred: true },
      { id: 'pub:p2', kind: 'publication' as const, label: names('Het Kadeblad'), full: 'Het Kadeblad, Netherlands', flag: '🇳🇱', removable: true, publisherId: 'p2', starred: true },
    ]),
  };
  const amsterdam = { countryCode: 'NL', region: 'North Holland', city: 'Amsterdam', normalized: 'amsterdam' };

  const undo = { undo: 'undo-sample' };
  const tellMera: FeedbackLevel['rows'][number] = { id: 'tell-mera', icon: 'mera', label: { key: 'feedbackTree.menu.tellMera' }, hint: { key: 'feedbackTree.menu.tellRoot' }, does: 'tellMera' };
  const feedbackRoot: FeedbackLevel = {
    id: 'root',
    title: { key: 'feedbackTree.menu.title' },
    rows: [
      {
        id: 'profile_change', icon: 'edit', label: { text: 'My profile needs a change' },
        opens: { id: 'profile_change', title: { text: 'What should change about “Lives in Amsterdam”?' }, rows: [{ id: 'less', icon: 'remove', label: { text: 'Show me less for this' }, leaf: 'less' }, { id: 'fact', icon: 'edit-note', label: { text: 'My details are wrong or out of date' }, does: 'openFact', factId: 'f1' }, tellMera] },
      },
      { id: 'not_about_fact', icon: 'link-off', label: { text: 'This story isn’t about “Lives in Amsterdam”' }, leaf: 'not_about_fact' },
      {
        id: 'wrong_place', icon: 'location-on', label: { text: 'Wrong place for me' },
        opens: {
          id: 'wrong_place', title: { text: 'Where should news for “Lives in Amsterdam” come from?' }, note: { text: 'This story is from The Harbour Lantern, a site in the United Kingdom.' },
          rows: [{ id: 'NL', icon: 'location-on', label: { text: 'Netherlands' }, leaf: 'wrong_place' }, { id: 'GLOBAL', icon: 'public', label: { text: 'Any country is fine' }, leaf: 'wrong_place' }, tellMera],
        },
      },
      {
        id: 'publication_issue', icon: 'newspaper', label: { text: 'Problem with The Harbour Lantern' },
        opens: { id: 'publication_issue', title: { text: 'About The Harbour Lantern' }, rows: [{ id: 'paywalled', icon: 'lock', label: { text: 'I can’t read it, it’s paywalled' }, leaf: 'paywalled' }, { id: 'never', icon: 'block', label: { text: 'Never show The Harbour Lantern' }, leaf: 'never', confirm: { title: { text: 'Never show this publication?' }, body: { text: 'You won’t see articles from The Harbour Lantern again. You can undo this anytime.' } } }, tellMera] },
      },
      tellMera,
    ],
  };

  const chat: ChatView = {
    conversationId: 'c1',
    openedOn: { kind: 'page', page: 'feed' },
    busy: false,
    phase: null,
    terminal: null,
    canRetry: false,
    blocked: false,
    messages: some<ChatView['messages'][number]>([
      { id: 'm1', role: 'user', text: 'I started learning the cello', cards: [] },
      {
        id: 'm2',
        role: 'assistant',
        text: wide('Nice. Shall I keep that in your profile?'),
        steps: [
          { id: 'm2-1', kind: 'think', label: { text: 'Thinking about what you said' }, state: 'done' },
          { id: 'm2-2', kind: 'facts', label: { text: 'Looking at your profile' }, state: 'done' },
        ],
        cards: [{ kind: 'facts', id: 'm2-0#1', options: ['Learns the cello', 'Plays the cello'], replaces: null, status: 'pending', saved: [], stale: false }],
      },
      { id: 'm3', role: 'assistant', text: 'You could follow this too.', cards: [{ kind: 'follow', id: 'm3-0', options: [{ label: 'The harbour bridge' }, { label: 'Cycling in Amsterdam' }], status: 'pending' }] },
      { id: 'm4', role: 'assistant', text: '', cards: [{ kind: 'proposal', id: 'm4-0', explanation: 'You skip most sports stories.', expectedEffects: 'Fewer sports stories in your Feed.', actions: [{ label: 'Show less sport' }], chooseOne: false, status: 'pending' }] },
    ]),
  };

  const ownFeed = (over: Partial<FeedView>): FeedView => ({ id: 'w1', url: 'https://harbour-lantern.example/rss', name: names('The Harbour Lantern'), publisherId: 'p1', countryCode: 'GBR', languageCode: 'en', status: 'ok', reason: null, lastSuccessAt: ago(9 * MIN), lastFetchAt: ago(9 * MIN), articles: 42, ...over });
  const checked: Writes['/api/news-source/check/'][1] = { state: 'ok', at: ago(0), lastArticleAt: ago(12 * MIN), articles24h: 1240 };
  const digest = { times: ['08:00'], everyMinutes: null, assistant: true };
  const keepRunning = { app: true as const, available: 'yes', on: true, broken: false, node: { path: '/Users/reader/.mera-news/node', version: '24.9.0' }, oldNode: null, minNode: '22.13', install: null, download: 'https://nodejs.org/en/download', copiesKey: false, log: '/Users/reader/.mera-news/logs/mera-news.log' };
  const prefs = { startupTab: 'feed' as const, autoInsert: true, minimap: true, relatedSort: 'best' as const };
  const steps = (kind === 'ai' ? ['live', 'trust', 'follow', 'facts', 'feed', 'ending'] : kind === 'agent' ? ['live', 'trust', 'follow', 'facts', 'ending'] : ['live', 'trust', 'follow', 'ending']) as Reads['/api/setup/']['steps'];
  const setupState: Reads['/api/setup/'] = {
    done: !setup,
    step: setup ? 'live' : 'ending',
    steps,
    added: { live: tabs.places.length - 1, trust: tabs.publications.length, follow: empty ? 0 : 2, facts: empty ? 0 : facts.length },
    ai: kind === 'ai',
    agent: kind === 'agent',
  };
  const status: Reads['/api/status/'] = {
    reading: kind === 'ai' ? 'on' : 'paused',
    everyMinutes: 15,
    readingNow: false,
    firstReadDone: !empty,
    lastRunAt: empty ? null : ago(6 * MIN),
    nextReadAt: kind === 'ai' ? new Date(now + 9 * MIN).toISOString() : null,
    unscored: 0,
    counts: { facts: empty ? 0 : 3, topics: empty ? 0 : 9, topicsPending: 0, picks: empty ? 0 : picks.length },
    problems: kind === 'none' ? [{ code: 'no_ai_service', who: 'person', fix: 'Set an AI service in Settings.' }] : [],
    limits: [],
    ai: kind === 'ai' ? { host: 'ai.example', model: 'large-model', relevanceModel: 'small-model', reasons: true } : null,
    ...news.status,
    agent: kind === 'agent',
    version: '0.5.0',
    firstRun: { step: setup ? 'setup' : 'done', setup: { done: setupState.done, step: setupState.step } },
  };

  const factPage: Reads['/api/fact/'] = {
    card: facts[0],
    articles: picks,
    addedAt: Object.fromEntries(picks.map((p, i) => [p.id, ago(i * HOUR)])),
    discarded: [pick(20, { level: null, note: { state: 'discarded', text: 'It is about another Amsterdam.', facts: [] } })],
    topics: [
      { id: 't1', text: 'Amsterdam cycling routes', stories: 4 },
      { id: 't2', text: wide('Amsterdam housing'), stories: 2 },
      { id: 't3', text: 'Amsterdam noord ferry', stories: 0 },
    ],
    showLess: [{ id: 'l1', text: 'Amsterdam football' }],
    topicsAuto: true,
    canSuggest: kind === 'ai',
    askRemoval: false,
    places: [{ id: 'NLD', label: 'Netherlands' }],
    anywhere: false,
    weekBefore: null,
    next: { id: 'f2', statement: facts[1].statement },
  };
  const feedPage: Writes['/api/feed/'][1] = empty
    ? { state: 'noProfile', session: 'feed-sample', reset: true, rows: [], total: 0, picks: 0, held: 0, newAbove: 0, progress: null, bar: { line: 'count', count: 0 } }
    : {
        state: 'ready',
        session: 'feed-sample',
        reset: true,
        rows: [
          ...picks.map((a, i) => ({ kind: 'card' as const, key: a.id, compact: i > 3, isNew: i < 2, seen: i > 2, reserveNote: a.note.state === 'writing', moreReports: i === 1 ? 4 : null, article: a })),
          ...(kind === 'ai' ? [{ kind: 'divider' as const, count: unread.length }, ...unread.map((a) => ({ kind: 'card' as const, key: a.id, compact: true, isNew: false, seen: false, reserveNote: false, moreReports: null, article: a }))] : []),
        ],
        total: picks.length + (kind === 'ai' ? unread.length : 0),
        picks: picks.length,
        held: 2,
        newAbove: 0,
        progress: null,
        bar: { line: 'count', count: picks.length },
      };
  const visits = some([
    { article: article(2, { ...dutch, opened: true }), at: ago(3 * HOUR) },
    { article: article(3, { opened: true }), at: ago(26 * HOUR) },
  ]);
  const topics = { status: 'done' as const, topics: factPage.topics.map(({ id, text }) => ({ id, text })) };
  const publicationPage: Reads['/api/publication/'] = { ...publications[0], shownName: publications[0].name, known: true, official: null, homepage: 'https://harbour-lantern.example/', languages: ['en'], categories: ['General'], score: 82, subscribeUrl: 'https://harbour-lantern.example/subscribe', opened30: 4, askSubscribed: false };
  const newsList = { items: [article(30), article(31, dutch), article(32, arabic), article(33, bare)], cursor: 'next' };
  const yours = countries.map(({ alpha3, name, flag }) => ({ code: alpha3, name, flag }));
  const file = { name: 'mera-news.md', text: '# Saved articles\n' };

  return {
    refused: news.refused,
    get: {
      '/api/status/': status,
      '/api/nav/': { feed: !empty, stories: !empty, library: false },
      '/api/feed/counts/': { published: 184_230, analysed: empty ? 0 : 412, relevant: empty ? 0 : 37, read: empty ? 0 : 5, lastRunAt: status.lastRunAt, problem: null },
      '/api/article/': { kind: 'pick', article: picks[1], moreReports: [article(41), article(42, arabic)] },
      '/api/article/visits/': { publication: picks[1].publisher, count: 3 },
      '/api/article/related/': { items: [article(51), article(52, dutch), article(53, bare)], cursor: null, restarted: false, subscribed: article(54, { starred: true }), count: 6 },
      '/api/feedback/': { title: picks[1].title, because: 'Lives in Amsterdam', root: feedbackRoot, answers: [] },
      '/api/facts/': { facts: some(facts) },
      '/api/fact/': factPage,
      '/api/fact/topic/': { topic: 'Amsterdam cycling routes', articles: picks.slice(0, 3) },
      '/api/onboarding/topics/': topics,
      '/api/changes/': {
        changes: some([
          { id: 'ch1', at: ago(2 * HOUR), source: 'chat', text: { text: 'Added the fact “Cycles to work”' }, undone: false, canUndo: true },
          { id: 'ch2', at: ago(30 * HOUR), source: 'feedback', text: { text: 'Shows less of “Amsterdam football”' }, undone: true, canUndo: false },
        ]),
      },
      '/api/explore/': tabs,
      '/api/countries/': { yours: some(yours), all: yours },
      '/api/publication/': publicationPage,
      '/api/publication/articles/': { ...newsList, sortable: true },
      '/api/publication/history/': { visits },
      '/api/publications/': { publications: some(publications), countries: some(countries) },
      '/api/followed/': { stories: some([story(), story({ id: 's2', title: 'Ferry strike', newCount: 0, latest: null, articles: 0, keepFor: 'always' })]) },
      '/api/followed/story/': {
        story: story(),
        grows: kind === 'ai',
        entries: [
          { article: article(2, { ...dutch, storyId: 's1' }), copies: [article(61, arabic)], isNew: true },
          { article: article(62, { storyId: 's1' }), copies: [], isNew: true },
          { article: article(63, { ...bare, storyId: 's1', publishedAt: ago(2 * DAY) }), copies: [], isNew: false },
        ],
        articles: 3,
      },
      '/api/followed/ideas/': { rows: kind === 'ai' ? [{ label: 'The harbour bridge', search: 'harbour bridge opening' }, { label: 'Night trains', search: 'night trains Europe' }] : [] },
      '/api/onboarding/news/': {
        groups: [{ key: 'follow:s3', kind: 'follow', storyId: 's3', status: 'ready', createdAt: Date.now(), cards: [picks[1], article(62), article(63, bare)].map((a) => ({ key: a.id, kind: 'row' as const, title: a.title, titleEn: a.titleEn, link: a.url!, publisher: a.publisher, publishedAt: a.publishedAt!, image: a.image ?? undefined, language: 'en' })) }],
      },
      '/api/followed/trending/': { rows: kind === 'ai' ? [{ label: 'Ferry strike', search: 'ferry strike' }] : [], settled: true },
      '/api/library/': { groupBy: 'newest', groups: some([{ title: null, articles: [pick(3, { saved: 'later' }), pick(2, { ...dutch, saved: 'later' })] }]), total: empty ? 0 : 2 },
      '/api/activity/': {
        cards: some(['publications', 'languages', 'days', 'opened', 'fresh', 'now', 'top'] as Reads['/api/activity/']['cards']),
        publications: some([
          { name: publications[0].name, country: 'GBR', publisherId: 'p1', visits: 9, lastAt: ago(3 * HOUR), daysAgo: 0 },
          { name: publications[1].name, country: 'NLD', publisherId: 'p2', visits: 4, lastAt: ago(26 * HOUR), daysAgo: 1 },
        ]),
        countries: some([{ alpha3: 'GBR', publications: 1, articles: 9 }, { alpha3: 'NLD', publications: 1, articles: 4 }]),
        languages: some([{ code: 'en', articles: 9, share: 0.69 }, { code: 'nl', articles: 4, share: 0.31 }]),
        days: Array.from({ length: 30 }, (_, i) => ({ day: day(i - 29), count: empty ? 0 : (i * 7) % 4, weekday: new Date(`${day(i - 29)}T00:00:00Z`).getUTCDay() })),
        daysRead: empty ? 0 : 22,
        opened: empty ? 0 : 13,
        fresh: { medianHours: empty ? null : 5, bands: empty ? [0, 0, 0, 0] : [6, 4, 2, 1], sampled: empty ? 0 : 13, total: empty ? 0 : 13 },
        now: { saved: empty ? 0 : 2, following: empty ? 0 : 2 },
      },
      '/api/activity/opened/': { visits },
      '/api/inbox/': {
        offers: some([{ id: 'o1', kind: 'duplicate' as const, summary: { text: 'Two facts say the same. Keep one?' }, takesFact: true }]),
        notes: some([
          { id: 'n1', type: 'fact_ended', unread: true, at: ago(5 * HOUR), title: { text: 'A fact ended' }, body: { text: 'Goes to Lisbon in spring' }, opens: { ended: true as const } },
          { id: 'n2', type: 'optimisation_plan', unread: false, at: ago(3 * DAY), title: { text: 'A tune-up for your profile' }, body: { text: '2 changes to look at' }, opens: { plan: true as const } },
        ]),
      },
      '/api/inbox/plan/': empty
        ? null
        : { changes: [{ id: 'c1', text: 'Remove the topic “Amsterdam noord ferry”' }], questions: [{ id: 'q1', question: 'Do you still follow the ferry strike?', why: 'You have not opened it for two weeks.', conflicts: ['Ferry crews vote on a new offer'], options: [{ text: 'Yes' }, { text: 'No' }], picked: 0 }] },
      '/api/setup/': setupState,
      '/api/prefs/': prefs,
      '/api/notify/': { ntfy: { on: true, saved: true, host: 'ntfy.example' }, webhook: { on: false, saved: false, host: null } },
      '/api/data/': { bytes: 48_300_000, freeBytes: 210_000_000_000, rows: [{ key: 'facts', count: empty ? 0 : 3 }, { key: 'article_suggestions', count: empty ? 0 : 412 }] },
      '/api/data/table/': { items: [{ id: 'f1', statement: 'Lives in Amsterdam', created_at: now - 6 * DAY }], cursor: null },
      '/api/chat/': chat,
      '/api/digest/': digest,
      '/api/ai/providers/': {
        providers: [
          { id: 'cloud', name: 'Example Cloud', baseUrl: 'https://ai.example/v1', chatModel: 'large-model', relevanceModel: 'small-model', listsModels: true, keyUrl: 'https://ai.example/keys', termsUrl: 'https://ai.example/terms', pricingUrl: 'https://ai.example/prices', setupUrl: null, local: null },
          { id: 'local', name: 'Example Local', baseUrl: 'http://127.0.0.1:11434/v1', chatModel: 'local-model', relevanceModel: 'local-model', listsModels: true, keyUrl: null, termsUrl: null, pricingUrl: null, setupUrl: 'https://local-ai.example/download', local: true },
          { id: 'other', name: 'Other', baseUrl: null, chatModel: null, relevanceModel: null, listsModels: true, keyUrl: null, termsUrl: null, pricingUrl: null, setupUrl: null, local: null },
        ],
      },
      '/api/ai/detect/': { machine: { memoryGb: 16, freeDiskGb: 210, canRunLocal: false, platform: 'darwin', arch: 'arm64' }, local: [{ id: 'local', name: 'Example Local', running: false, models: [] }] },
      '/api/agent/': { command: '/Users/reader/.mera-news/mera-news', args: ['mcp'], platform: 'darwin', mcpUrl: 'http://127.0.0.1:8787/mcp', mcpb: 'https://github.com/Mera-News/mera-news-pod/releases/latest/download/mera-news.mcpb' },
      '/api/agent/apps/': { apps: [] },
      '/api/keep-running/': keepRunning,
      '/api/update/': { supervised: true, version: '0.5.0', latest: null, failed: null },
      ...news.get,
    },
    post: {
      '/api/undo/': { ok: true },
      '/api/feed/': feedPage,
      '/api/feed/seen/': { ok: true },
      '/api/feed/refresh/': { started: true },
      '/api/article/opened/': { ok: true },
      '/api/article/visited/': { ok: true },
      '/api/feedback/answer/': { said: { text: 'Less for this' }, cause: 'config' },
      '/api/feedback/close/': { changed: 1, mistakes: 0, ...undo },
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
      '/api/fact/edit/': factPage,
      '/api/onboarding/topics/remove/': { removed: true },
      '/api/onboarding/topics/undo/': { undone: true },
      '/api/onboarding/topics/more/': { added: 2 },
      '/api/onboarding/topics/retry/': { retrying: true },
      '/api/changes/undo/': { ok: true },
      '/api/explore/add/': { ...tabs, side: 'places', open: tabs.places.length - 1 },
      '/api/explore/remove/': { ...tabs, ...undo },
      '/api/explore/order/': tabs,
      '/api/explore/list/': { ...newsList, items: newsList.items.map((a, i) => ({ ...a, sources: i ? null : 12 })), state: 'ok', sortable: true, hours: 24 },
      '/api/explore/find-place/': {
        countries: [{ alpha2: 'NL', name: 'Netherlands', flag: '🇳🇱', open: empty ? null : 1 }],
        towns: [{ place: amsterdam, name: 'Amsterdam', region: 'North Holland', country: 'Netherlands', open: empty ? null : 2 }],
        towned: true,
      },
      '/api/explore/find-publication/': { publications: publications.slice(0, 2).map((p, i) => ({ publisherId: p.publisherId!, name: p.name, country: p.country, countryName: p.countryName, open: empty ? null : i })) },
      '/api/search/': newsList,
      '/api/publications/find/': { countries, publications },
      '/api/publications/country/': { items: publications.slice(0, 2), cursor: null },
      '/api/publications/set/': { choice: 'preferred', ...undo },
      '/api/publications/keep/': { ok: true },
      '/api/publications/not-yet/': { ok: true },
      '/api/publications/drop-country/': undo,
      '/api/followed/options/': { options: [{ label: 'Harbour bridge', search: 'harbour bridge', own: true }, { label: 'Harbour bridge opening', search: 'harbour bridge opening' }] },
      '/api/followed/follow/': { id: 's1', state: 'followed', hint: 'Following this story.' },
      '/api/followed/unfollow/': { removed: true },
      '/api/followed/remove/': { removed: true },
      '/api/followed/keep/': { keepFor: '1w' },
      '/api/followed/seen/': { ok: true },
      '/api/library/group/': { ok: true },
      '/api/library/save/': { saved: 'later', ...undo },
      '/api/library/unsave/': undo,
      '/api/library/export/': file,
      '/api/inbox/read/': { ok: true },
      '/api/inbox/remove/': { ok: true },
      '/api/inbox/answer/': { done: true, needsAi: false, followed: null },
      '/api/inbox/add-back/': { done: true },
      '/api/inbox/plan/': { applied: true },
      '/api/first-run/': { step: 'setup' },
      '/api/setup/go/': setupState,
      '/api/setup/finish/': { open: kind === 'none' ? 'explore' : 'feed' },
      '/api/prefs/': prefs,
      '/api/reading/': status,
      '/api/reading/now/': { result: 'ran' },
      '/api/notify/': { set: true, restart: 'now' },
      '/api/data/export/': { ...file, name: 'reading-history.md' },
      '/api/data/clear/': { ok: true },
      '/api/ai/': { set: true },
      '/api/ai/models/': { models: ['large-model', 'small-model'] },
      '/api/ai/reasons/': { set: true },
      '/api/ai/remove/': { set: true },
      '/api/digest/': digest,
      '/api/chat/open/': chat,
      '/api/chat/send/': { accepted: true, view: chat },
      '/api/chat/stop/': chat,
      '/api/chat/retry/': chat,
      '/api/chat/new/': { ...chat, messages: [] },
      '/api/chat/older/': { messages: [{ id: 'm0', role: 'user', text: 'What is new in my town?', earlier: true, cards: [] }], more: false, cursor: null },
      '/api/chat/act/': chat,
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

// The news server in every state its pages can meet, as the replies of the routes that tell of it.
// Every publication here is made up.
import type { ErrorReply, FeedView, NewsHealth, NewsServerView, ProblemCode, PublicationList, PublicationRow3, Reads } from '../../src/reply-types';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const NEWS_SCENES = [
  // Nothing chosen yet, and this computer in each of its cases.
  'new', 'unsupported', 'manual', 'before',
  // Setting up a news server on this computer, stage by stage.
  'downloading', 'unpacking', 'failed-download', 'downloaded', 'starting', 'model', 'model-failed', 'first-fetch',
  // In use on this computer.
  'own', 'own-asked', 'own-fetching', 'own-late', 'own-stopped', 'own-empty', 'own-missing', 'own-offline', 'own-problems', 'own-update',
  // The Mera News server.
  'mera', 'mera-key', 'mera-limit', 'mera-stale', 'mera-unread', 'mera-paused',
  // Another one.
  'other', 'other-unreachable', 'other-old',
] as const;
export type NewsScene = (typeof NEWS_SCENES)[number];

type NewsReads = Pick<Reads, '/api/news-source/' | '/api/news-server/' | '/api/news-health/' | '/api/sources/' | '/api/sources/list/'>;
export interface NewsReplies {
  get: NewsReads;
  /** The launcher's view, which every change of the news server answers. */
  server: NewsServerView;
  /** Routes the pod refuses in this scene, with status 400. */
  refused: Partial<Record<keyof NewsReads, ErrorReply>>;
  /** What the scene changes in `/api/status/`. */
  status: { dataServer: { host: string }; lastRunAt?: string; reading?: 'paused' };
}

// Rows per country and language, about as the real list has them; the USA fills it up to 7,149.
const COUNTRIES: [string, string, number][] = [
  ['NLD', 'nl', 76], ['BEL', 'nl', 27], ['DEU', 'de', 113], ['GBR', 'en', 247], ['SVN', 'sl', 16], ['BRA', 'pt', 468], ['CAN', 'en', 461], ['ARG', 'es', 312],
  ['IND', 'hi', 283], ['ESP', 'es', 190], ['FRA', 'fr', 170], ['ITA', 'it', 160], ['EGY', 'ar', 60], ['JPN', 'ja', 90], ['MEX', 'es', 210], ['USA', 'en', 0],
];
const TOTAL = 7149;
const FIRST = ['Harbour', 'Quay', 'Kade', 'Río', 'North', 'Lantern', 'Meadow', 'Bridge', 'Copper', 'Ferry', 'Orchard', 'Tide'];
const LAST = ['Courier', 'Notes', 'Blad', 'Gazette', 'Post', 'Wire', 'Observer'];

let list: PublicationList | undefined;
/** 7,149 publications, the shape and size of the real list. */
export function publicationList(): PublicationList {
  if (list) return list;
  const rows: PublicationRow3[] = [];
  for (const [alpha3, language, count] of COUNTRIES) {
    const n = count || TOTAL - rows.length;
    for (let i = 0; i < n; i++) {
      const round = Math.floor(i / (FIRST.length * LAST.length));
      const name = `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]}${round ? ` ${round + 1}` : ''}`;
      const site = `${alpha3.toLowerCase()}-${i + 1}.example`;
      // The last two rows of a country are a second section of its first paper, and a government office.
      if (i === n - 2) rows.push([rows[rows.length - i][0], alpha3, language, `https://${alpha3.toLowerCase()}-1.example/cars/rss`, `${alpha3.toLowerCase()}-1.example`, 'Cars']);
      else rows.push([i === n - 1 ? `Office of Records ${alpha3}` : name, alpha3, language, `https://${site}/rss`, site]);
    }
  }
  return (list = { id: '2cfd05eb763c', rows });
}

/** `ai`: an AI service is set, so Mera News reads by itself. `every`: what "Fetches" was last set to. `rows`: the publications chosen, by their row in the list; the first 20 by default. */
export function newsScene(scene: NewsScene, o: { ai: boolean; long?: boolean; every?: number | null; rows?: number[] }): NewsReplies {
  const now = Date.now();
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const own = scene.startsWith('own') || ['starting', 'model', 'model-failed', 'first-fetch'].includes(scene);
  const other = scene.startsWith('other');
  const kind = own ? 'own' : other ? 'other' : 'mera';
  const host = own ? '127.0.0.1:8788' : other ? 'news.example.org' : 'api.mera.news';
  const every = scene === 'own-asked' ? null : o.every === undefined ? 30 : o.every;
  const fetching = scene === 'first-fetch' || scene === 'own-fetching';
  const early = ['starting', 'model', 'model-failed'].includes(scene);
  const gone = scene === 'own-missing' || ['new', 'unsupported', 'manual', 'before', 'downloading', 'unpacking', 'failed-download'].includes(scene) || !own;
  const lastFetch = scene === 'own-late' ? 14 * DAY : scene === 'own-asked' ? 9 * HOUR : 12 * MIN;

  const server: NewsServerView = {
    state: 'downloaded',
    error: null,
    doneBytes: 0,
    bytes: 76_391_699,
    diskBytes: 290_414_108,
    modelBytes: 135_392_016,
    program: '/Users/reader/Mera News/news-server',
    data: '/Users/reader/Mera News/store',
    dataBytes: own || scene === 'before' ? 149_000_000 : 0,
    inUse: own,
    running: own ? 'ready' : 'off',
    update: null,
    everyMinutes: every,
    startedAt: own ? ago(5 * HOUR + 12 * MIN) : null,
    doing: null,
    deleted: null,
    fault: null,
    ...(gone && { state: 'not_downloaded' as const, running: own ? ('waiting' as const) : ('off' as const), startedAt: null }),
    ...(scene === 'unsupported' && { state: 'unsupported' as const, bytes: null, diskBytes: null, modelBytes: null }),
    ...(scene === 'downloading' && { state: 'downloading' as const, doneBytes: 32_000_000 }),
    ...(scene === 'unpacking' && { state: 'unpacking' as const }),
    ...(scene === 'downloaded' && { state: 'downloaded' as const }),
    ...(['failed-download', 'own-missing'].includes(scene) && {
      error: { code: 'news_server_offline', message: 'GitHub could not be reached, so the news server was not downloaded.', next: 'Check the internet connection, then try again.' },
    }),
    ...(scene === 'starting' && { running: 'starting' as const, dataBytes: 0 }),
    ...(scene === 'own-stopped' && { running: 'failed' as const, startedAt: null, fault: { code: 'store_locked', message: 'Another program is using the news on this computer.' } }),
    ...(scene === 'own-update' && { update: { version: '0.6.0', bytes: 76_900_000, doneBytes: null } }),
  };

  const done = fetching ? 12 : 20;
  const failedAll = scene === 'own-offline';
  const failed = (i: number) => failedAll || (scene === 'own-problems' ? i % 3 === 0 : i === 6 || i === 13);
  const known = publicationList().rows;
  const chosen = scene === 'own-empty' || scene === 'starting' ? [] : (o.rows ?? Array.from({ length: 20 }, (_, i) => i));
  const feeds: FeedView[] = chosen
    .map((row) => known[row]!)
    .map(([name, alpha3, language, url], i) => {
      const waiting = early || (scene === 'first-fetch' && i >= done);
      const bad = !waiting && failed(i);
      const at = fetching && i < done ? ago(MIN / 2) : ago(lastFetch);
      return {
        id: `n${i}`,
        url,
        name: o.long ? `${name} and Surrounding Municipalities Evening Edition` : name,
        publisherId: `p${i}`,
        countryCode: alpha3,
        languageCode: language,
        status: waiting ? 'not_fetched' : bad ? 'failed' : 'ok',
        reason: bad ? (failedAll ? 'getaddrinfo ENOTFOUND nld-1.example' : i === 6 ? 'HTTP 404.' : 'HTTP 403.') : null,
        lastSuccessAt: waiting ? null : bad ? (i === 13 ? null : ago(3 * DAY)) : at,
        lastFetchAt: waiting ? null : at,
        articles: waiting || i === 13 ? 0 : 41 - i,
      };
    });
  const count = (status: string) => feeds.filter((f) => f.status === status).length;
  const articles = feeds.reduce((sum, f) => sum + f.articles, 0);
  const sources: Reads['/api/sources/'] = {
    feeds,
    status: {
      articles,
      lastIngestAt: early || scene === 'first-fetch' || !feeds.length ? null : ago(lastFetch - 5000),
      fetching,
      feeds: { total: feeds.length, ok: count('ok'), failed: count('failed'), notFetched: count('not_fetched') },
      ingest: fetching ? { startedAt: ago(MIN), feedsTotal: feeds.length, feedsDone: Math.min(done, feeds.length), articlesNew: 340 } : null,
      model: {
        id: 'e5-small',
        state: scene === 'model' ? 'downloading' : scene === 'model-failed' ? 'failed' : 'ready',
        doneBytes: scene === 'model' ? 90_000_000 : null,
        totalBytes: scene === 'model' ? 135_392_016 : null,
        message: scene === 'model-failed' ? 'The download was cut off.' : null,
      },
      problems: [],
    },
  };

  const problem = (code: ProblemCode, stops = false, vars: Record<string, string | number> = {}) => ({ code, stops, vars });
  const midnight = new Date(now);
  midnight.setUTCHours(24, 0, 0, 0);
  const problems: Partial<Record<NewsScene, NewsHealth['problems']>> = {
    'model-failed': [problem('model', true)],
    'own-late': [problem('late', false, { at: ago(lastFetch) })],
    'own-stopped': [problem('stopped', true)],
    'own-missing': [problem('missing', true)],
    'own-offline': [problem('offline', true)],
    'own-problems': [problem('disk_low', false, { free: 1_200_000_000 }), problem('too_long', false, { seconds: 41 * 60, minutes: 30, better: 180 }), problem('many_failed', false, { failed: 7, total: 20 })],
    'own-update': [problem('some_failed', false, { failed: 2, days: 3 }), problem('update', false, { version: '0.6.0', bytes: 76_900_000 })],
    'mera-key': [problem('key', true)],
    'mera-limit': [problem('limit', true, { at: midnight.toISOString() })],
    'mera-stale': [problem('stale', false, { at: ago(3 * DAY) })],
    'mera-unread': [problem('not_read', false, { at: ago(3 * DAY) })],
    'mera-paused': [problem('not_read', false, { at: ago(3 * DAY) })],
    'other-unreachable': [problem('unreachable', true)],
    'other-old': [problem('too_old', true)],
  };
  const unread = scene === 'mera-unread' || scene === 'mera-paused';
  const lastRead = unread ? 3 * DAY : 4 * MIN;
  const idle = feeds.length > 0 && !early && scene !== 'first-fetch';
  const checkState = ({ 'mera-key': 'key_refused', 'mera-limit': 'limit', 'other-unreachable': 'unreachable', 'other-old': 'too_old' } as const)[scene as string];
  const health: NewsHealth = {
    kind,
    host,
    everyMinutes: own ? every : null,
    problems: problems[scene] ?? (scene === 'own' ? [problem('some_failed', false, { failed: 2, days: 3 })] : []),
    read: o.ai ? { lastAt: ago(lastRead), nextAt: unread ? null : new Date(now + 11 * MIN).toISOString(), now: false, paused: scene === 'mera-paused' } : null,
    own: own
      ? {
          lastFetch: idle ? { endedAt: ago(lastFetch - 5000), seconds: scene === 'own-problems' ? 41 * 60 : 5 } : null,
          nextFetchAt: idle && every !== null && scene !== 'own-late' && !fetching ? new Date(now + 18 * MIN).toISOString() : null,
          newsBytes: idle ? 5_000_000 : 0,
          growsPerDay: idle ? 4_000_000 : null,
          freeBytes: scene === 'own-problems' ? 1_200_000_000 : 212_000_000_000,
          day: idle ? Array.from({ length: 24 }, (_, i) => ({ from: ago((24 - i) * HOUR), articles: (i * 11) % 46 })) : null,
          new24h: idle ? Array.from({ length: 24 }, (_, i) => (i * 11) % 46).reduce((a, b) => a + b, 0) : null,
        }
      : null,
    check: own || scene === 'new' ? null : { state: checkState ?? 'ok', at: ago(MIN), lastArticleAt: checkState ? null : ago(scene === 'mera-stale' ? 3 * DAY : 6 * MIN), articles24h: checkState ? null : other ? 1240 : 184_230 },
  };

  const down: ErrorReply = { error: 'store_unreachable', message: 'Your news server could not be reached.', next: 'Restart Mera News and try again.' };
  const refused: NewsReplies['refused'] = !own
    ? { '/api/sources/': { error: 'not_own_sources', message: 'Your news comes from Mera News.', next: 'Choose your own publications only when the news server is on this computer.' } }
    : scene === 'own-missing'
      ? { '/api/sources/': { error: 'news_server_coming', message: 'The news server is not on this computer. Your sources and news are kept.', next: 'See its download on the News server page.' } }
      : scene === 'own-stopped' || scene === 'starting'
        ? { '/api/sources/': down }
        : {};
  return {
    get: {
      '/api/news-source/': {
        kind,
        url: own ? `http://${host}` : `https://${host}`,
        keySaved: !['new', 'unsupported', 'manual', 'before', 'downloading', 'unpacking', 'failed-download', 'downloaded'].includes(scene),
        keyFromApp: false,
        other: other || scene === 'mera' ? { host: 'news.example.org', url: 'https://news.example.org' } : null,
        supervised: scene !== 'manual',
        ownSources: server.state === 'downloaded',
      },
      '/api/news-server/': scene === 'manual' ? { supervised: false } : { supervised: true, ...server },
      '/api/news-health/': health,
      '/api/sources/': sources,
      '/api/sources/list/': scene === 'unsupported' || scene === 'manual' ? { id: null, rows: [] } : publicationList(),
    },
    server,
    refused,
    status: { dataServer: { host }, ...(unread && { lastRunAt: ago(lastRead) }), ...(scene === 'mera-paused' && { reading: 'paused' as const }) },
  };
}

import { mkdirSync, mkdtempSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { PluginContext, PodPlugin, PodServices, PodStatus } from 'mera-news-pod/plugin-api';
import { createPlugin } from '../src';
import { siteLink } from '../src/link';
import { samples, type Samples } from './fixtures/replies';

export const SITE = path.resolve(__dirname, '..', 'site', 'out');

// The routes read the install's own files (the version, updates, the news server): an empty folder, never
// this computer's ~/.mera-news. A test with an install of its own sets this again after its imports.
process.env.MERA_NEWS_APP_HOME = mkdtempSync(path.join(os.tmpdir(), 'web-no-app-'));

export const STATUS = {
  reading: 'paused',
  everyMinutes: 15,
  readingNow: false,
  firstReadDone: false,
  lastRunAt: null,
  nextReadAt: null,
  unscored: 0,
  counts: { facts: 2, topics: 9, topicsPending: 0, picks: 0 },
  problems: [],
  limits: [],
  ai: null,
  dataServer: { host: 'api.mera.news' },
} satisfies PodStatus;

export interface Reply {
  status: number;
  body: string;
  headers: http.IncomingHttpHeaders;
}

export interface Running {
  plugin: PodPlugin;
  home: string;
  dataDir: string;
  logs: string[];
  port(): number;
  origin(): string;
  request(o: { path?: string; method?: string; headers?: Record<string, string | undefined>; body?: string | Buffer }): Promise<Reply>;
  session(code: string): Promise<Reply>;
  stop(): Promise<void>;
}

/** The parts of a pod's services a test replaces: only the calls it names. */
export type Over = { [K in keyof PodServices]?: Partial<PodServices[K]> };

/** Every service, answering with the sample replies, so a route test names only the calls it looks at. Typed whole, so a changed service breaks here. */
export function sampleServices(over: Over = {}, s: Samples = samples()): PodServices {
  const { get, post } = s;
  const notUsed = () => Promise.reject(new Error('the samples have no answer for this call'));
  const ok = async () => ({ ok: true as const });
  const publicationArticles = async () => get['/api/publication/articles/'];
  const { agent: _agent, version: _version, firstRun: _firstRun, ...status } = get['/api/status/'];
  const base: PodServices = {
    reading: { status: async () => status, set: async () => status, readNow: async () => 'ran' },
    events: { on: () => () => {} },
    undo: { run: ok },
    feed: { open: async () => post['/api/feed/'], seen: ok, counts: async () => get['/api/feed/counts/'], refresh: async () => post['/api/feed/refresh/'] },
    article: { get: async () => get['/api/article/'], visits: async () => get['/api/article/visits/'], related: async () => get['/api/article/related/'], opened: ok, visited: ok },
    feedback: { open: async () => get['/api/feedback/'], answer: async () => post['/api/feedback/answer/'], close: async () => post['/api/feedback/close/'] },
    facts: { cards: async () => get['/api/facts/'], page: async () => get['/api/fact/'], topicArticles: async () => get['/api/fact/topic/'], edit: async () => post['/api/fact/edit/'] },
    changes: { list: async () => get['/api/changes/'], undo: ok },
    explore: {
      tabs: async () => get['/api/explore/'],
      add: async () => post['/api/explore/add/'],
      remove: async () => post['/api/explore/remove/'],
      order: async () => post['/api/explore/order/'],
      list: async () => post['/api/explore/list/'],
      findPlaces: async () => post['/api/explore/find-place/'],
      findPublications: async () => post['/api/explore/find-publication/'],
      search: async () => post['/api/search/'],
    },
    publications: {
      page: async () => get['/api/publication/'],
      articles: publicationArticles,
      history: async () => get['/api/publication/history/'],
      mine: async () => get['/api/publications/'],
      find: async () => post['/api/publications/find/'],
      ofCountry: async () => post['/api/publications/country/'],
      set: async () => post['/api/publications/set/'],
      keep: ok,
      notYet: ok,
      dropCountry: async () => post['/api/publications/drop-country/'],
    },
    followed: {
      list: async () => get['/api/followed/'],
      get: notUsed,
      follow: async () => post['/api/followed/follow/'],
      unfollow: async () => post['/api/followed/unfollow/'],
      removeArticle: async () => post['/api/followed/remove/'],
      setKeepFor: async (_id, keepFor) => ({ keepFor }),
      page: async () => get['/api/followed/story/'],
      seen: ok,
      ideas: async () => get['/api/followed/ideas/'],
      trending: async () => get['/api/followed/trending/'],
    },
    library: { saved: async () => get['/api/library/'], setGroupBy: ok, save: async () => post['/api/library/save/'], unsave: async () => post['/api/library/unsave/'], export: async () => post['/api/library/export/'] },
    activity: { figures: async () => get['/api/activity/'], opened: async () => get['/api/activity/opened/'] },
    inbox: {
      list: async () => get['/api/inbox/'],
      read: ok,
      remove: ok,
      answer: async () => post['/api/inbox/answer/'],
      addBack: async () => post['/api/inbox/add-back/'],
      plan: async () => get['/api/inbox/plan/'],
      applyPlan: async () => ({ applied: true }),
      dropPlan: ok,
    },
    nav: { dots: async () => get['/api/nav/'] },
    setup: { state: async () => get['/api/setup/'], go: async () => post['/api/setup/go/'], finish: async () => post['/api/setup/finish/'] },
    settings: {
      prefs: async () => get['/api/prefs/'],
      setPrefs: async () => post['/api/prefs/'],
      notify: async () => get['/api/notify/'],
      setNotify: async () => ({ set: true }),
      data: async () => get['/api/data/'],
      table: async () => get['/api/data/table/'],
      exportHistory: async () => post['/api/data/export/'],
      clear: ok,
    },
    chat: {
      open: async () => post['/api/chat/open/'],
      send: async () => ({ accepted: true }),
      stop: () => {},
      retry: () => true,
      newChat: async () => post['/api/chat/new/'],
      older: async () => post['/api/chat/older/'],
      act: async () => post['/api/chat/act/'],
      view: async () => get['/api/chat/'],
      watch: () => () => {},
    },
    aiService: { set: async () => ({ set: true }), models: async () => post['/api/ai/models/'], providers: () => [], setReasons: async () => ({ set: true }), clear: async () => ({ set: true }) },
    newsSource: { get: async () => get['/api/news-source/'], set: async () => ({ set: true }), check: async () => post['/api/news-source/check/'], forget: ok },
    profile: { get: notUsed, addFacts: notUsed, removeFacts: async (ids) => ({ removed: ids.map((id) => ({ id, statement: 'x', topics: [] })), notFound: [] }), editTopics: async () => ({ results: [] }), addTopics: notUsed },
    // Each named by the test that uses it: the pages read these through the areas above.
    onboarding: {} as never,
    suggestions: {} as never,
    stories: {} as never,
    commands: {} as never,
    model: {} as never,
    news: {} as never,
    display: {} as never,
  };
  for (const [k, v] of Object.entries(over)) Object.assign(base[k as keyof PodServices], v);
  return base;
}

/** `run`, signed in. `get` and `post` answer the status and the parsed body. */
export async function signedIn(opts: Parameters<typeof run>[0] = {}) {
  const r = await run(opts);
  const code = /#c=(.+)$/.exec(siteLink(r.dataDir))![1];
  const { session } = JSON.parse((await r.session(code)).body) as { session: string };
  const headers = { 'x-mera-site': '2', authorization: `Bearer ${session}`, origin: r.origin(), 'content-type': 'application/json' };
  const ask = async (path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const res = await r.request({ path, headers, ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }) });
    return { status: res.status, body: res.body ? JSON.parse(res.body) : null };
  };
  return { r, headers, get: (path: string) => ask(path), post: (path: string, body: object = {}) => ask(path, body) };
}

/** The web plugin on fake services, serving the built export, on a free port. */
export async function run(opts: { status?: () => Promise<PodStatus>; services?: Partial<PodServices>; config?: object; before?: (dataDir: string) => void; home?: string } = {}): Promise<Running> {
  const home = opts.home ?? mkdtempSync(path.join(os.tmpdir(), 'web-plugin-'));
  const dataDir = path.join(home, 'data', 'plugins', 'web');
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  opts.before?.(dataDir);
  const logs: string[] = [];
  const log = (m: string) => void logs.push(m);
  const services = { reading: { status: opts.status ?? (async () => STATUS) }, ...opts.services } as unknown as PodServices;
  const ctx: PluginContext = { podApi: 2, meraNewsApp: null, services, config: { port: 0, ...opts.config }, dataDir, log: { debug: log, info: log, warn: log, error: log }, estimateTokens: (t) => t.length / 4 };
  const plugin = await createPlugin(ctx);
  await plugin.start();
  const port = () => Number(/127\.0\.0\.1:(\d+)/.exec(plugin.describe!()[0])![1]);
  const origin = () => `http://127.0.0.1:${port()}`;
  const request: Running['request'] = ({ path: p = '/', method = 'GET', headers = {}, body }) =>
    new Promise((resolve, reject) => {
      const h: Record<string, string> = { host: `127.0.0.1:${port()}` };
      for (const [k, v] of Object.entries(headers)) if (v === undefined) delete h[k];
      else h[k] = v;
      // A fresh connection per request: a kept-alive socket can outlive a restart on the same port and be reset.
      const req = http.request({ host: '127.0.0.1', port: port(), path: p, method, headers: h, setHost: false, agent: false }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers }));
      });
      req.setTimeout(5000, () => req.destroy(new Error('no answer within 5 seconds')));
      req.on('error', reject);
      req.end(body);
    });
  return {
    plugin,
    home,
    dataDir,
    logs,
    port,
    origin,
    request,
    session: (code) =>
      request({ path: '/api/session/', method: 'POST', headers: { origin: origin(), 'content-type': 'application/json' }, body: JSON.stringify({ code }) }),
    stop: () => plugin.stop(),
  };
}

// Your own sources: add or remove a feed, load a starter set, fetch now. Only when the news comes from
// the one-computer store on this machine; its control GraphQL answers on loopback. The store sends no
// Origin header requirement beyond refusing any, so the request carries content-type and nothing else.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { appHome, controlRequest, supervised, type NewsServerView } from './app-home';
import { notReady } from './args';
import { NewsError } from './news';

type Services = Pick<PodServices, 'reading'>;

const LOOPBACK = /^127\.0\.0\.1:\d{1,5}$/;
const SELECTOR = /^(country:([A-Z]{3}|GLOBAL)|language:[a-z]{2,3}(-[A-Za-z0-9]{2,8})?)$/;

const FEED = 'id url name publisherId countryCode languageCode status reason lastSuccessAt lastFetchAt articles';
const STATUS = 'articles lastIngestAt fetching feeds { total ok failed notFetched } ingest { startedAt feedsTotal feedsDone articlesNew } model { id state doneBytes totalBytes message } problems { code message }';

const bad = (message: string) => new NewsError('bad_input', message, 'Check it and try again.');

/** `dataDir` is the plugin's own folder: the time of `publications-added` in it says when publications were last added. */
export function createSources(services: Services, _dataDir: string) {
  /** The store's address, or the refusal when the news does not come from the store on this machine. */
  async function store(): Promise<string> {
    const host = (await services.reading.status()).dataServer.host;
    if (typeof host !== 'string' || !LOOPBACK.test(host)) throw new NewsError('not_own_sources', 'Your news comes from Mera News.', 'Use your own sources only when Mera News reads from this computer.');
    return host;
  }

  async function call<T>(operationName: string, query: string, variables: object = {}): Promise<T> {
    const host = await store();
    let reply: { data?: T; errors?: { message?: string; extensions?: { code?: string } }[] };
    try {
      // The pod's own guarded fetch, read at call time. Only content-type: the store refuses any Origin.
      const res = await fetch(`http://${host}/graphql`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operationName, query, variables }), redirect: 'error' });
      reply = (await res.json()) as typeof reply;
    } catch {
      // Only the launcher knows whether an older version's copy runs until the program is here.
      const server = supervised() ? await controlRequest(appHome(), 'GET', '/news-server').then((v) => v as NewsServerView, () => null) : null;
      if (server?.inUse && server.state !== 'downloaded') {
        throw new NewsError('news_server_coming', 'The news server is not on this computer. Your sources and news are kept.', 'See its download on the News server page.');
      }
      throw new NewsError('store_unreachable', 'Your own sources could not be reached.', 'Restart Mera News and try again.');
    }
    const err = reply.errors?.[0];
    if (err) {
      const code = typeof err.extensions?.code === 'string' ? err.extensions.code.toLowerCase().slice(0, 40) : 'store_failed';
      throw new NewsError(code, typeof err.message === 'string' ? err.message.slice(0, 500) : 'Your own sources could not do that.', 'Check it and try again.');
    }
    if (!reply.data) throw new NewsError('store_unreachable', 'Your own sources could not be reached.', 'Restart Mera News and try again.');
    return reply.data;
  }

  const ingest = () => call<{ ingestNow: unknown }>('IngestNow', 'mutation IngestNow { ingestNow { queued running } }');

  return {
    reads: {
      '/api/sources/list/': notReady,
      async '/api/sources/'() {
        const [f, s] = await Promise.all([
          call<{ feeds: unknown[] }>('LocalFeeds', `query LocalFeeds { feeds { ${FEED} } }`),
          call<{ localStatus: unknown }>('LocalStatus', `query LocalStatus { localStatus { ${STATUS} } }`),
        ]);
        return { feeds: f.feeds, status: s.localStatus };
      },
      async '/api/sources/starters/'() {
        const { starterSets } = await call<{ starterSets: { selector: string }[] }>('StarterSets', 'query StarterSets { starterSets { selector kind code publications } }');
        // Only sets the load below takes: the feed list holds a few codes that name nothing.
        return { sets: starterSets.filter((s) => SELECTOR.test(s.selector)) };
      },
    } as Record<string, (q: URLSearchParams) => Promise<unknown>>,
    writes: {
      '/api/sources/change/': notReady,
      async '/api/sources/add/'(body) {
        const a = body.address;
        if (typeof a !== 'string' || a.length < 1 || a.length > 500) throw bad('Give the address of a site or its feed, up to 500 characters.');
        const r = await call<{ addFeed: unknown }>('AddFeed', `mutation AddFeed($address: String!) { addFeed(address: $address) { ${FEED} } }`, { address: a });
        await ingest();
        return { feed: r.addFeed };
      },
      async '/api/sources/remove/'(body) {
        const u = body.url;
        if (typeof u !== 'string' || u.length < 1 || u.length > 2000) throw bad('Say which feed to remove.');
        return { removed: (await call<{ removeFeed: boolean }>('RemoveFeed', 'mutation RemoveFeed($url: String!) { removeFeed(url: $url) }', { url: u })).removeFeed };
      },
      async '/api/sources/fetch/'() {
        return (await ingest()).ingestNow;
      },
      async '/api/sources/starters/'(body) {
        const o = body.only;
        if (!Array.isArray(o) || o.length < 1 || o.length > 20 || !o.every((x) => typeof x === 'string' && SELECTOR.test(x))) throw bad('Choose 1 to 20 starter sets from the list.');
        const r = await call<{ loadFeeds: unknown }>('LoadFeeds', 'mutation LoadFeeds($only: [String!]!) { loadFeeds(only: $only) { loaded created updated } }', { only: o });
        await ingest();
        return r.loadFeeds;
      },
    } as Record<string, (body: Record<string, unknown>) => Promise<unknown>>,
  };
}

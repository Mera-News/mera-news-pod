// The publications of the news server on this computer: list, add, remove, fetch now. Only when the
// news comes from the one the launcher runs; its control GraphQL answers on loopback. The store sends
// no Origin header requirement beyond refusing any, so the request carries content-type and nothing else.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { PodServices } from 'mera-news-pod/plugin-api';
import { appHome, appPaths, controlRequest, supervised, type NewsServerView } from './app-home';
import { NewsError } from './news';
import { isOwn } from './news-source';
import type { PublicationList, SourcesReply } from './reply-types';

type Services = Pick<PodServices, 'reading'>;

/** In the plugin's data folder; its time says when publications were last added. */
export const ADDED_FILE = 'publications-added';

const FEED = 'id url name publisherId countryCode languageCode status reason lastSuccessAt lastFetchAt articles';
const STATUS = 'articles lastIngestAt fetching feeds { total ok failed notFetched } ingest { startedAt feedsTotal feedsDone articlesNew } model { id state doneBytes totalBytes message } problems { code message }';

const bad = (message: string) => new NewsError('bad_input', message, 'Check it and try again.');

/** The launcher's view of the news server, or null when there is no launcher to ask. */
export const newsServerView = async (): Promise<NewsServerView | null> =>
  supervised() ? controlRequest(appHome(), 'GET', '/news-server').then((v) => v as NewsServerView, () => null) : null;

/** One question to the news server at `host`, its refusal as this website's. */
export async function askStore<T>(host: string, operationName: string, query: string, variables: object = {}): Promise<T> {
  let reply: { data?: T; errors?: { message?: string; extensions?: { code?: string } }[] };
  try {
    // The pod's own guarded fetch, read at call time. Only content-type: the store refuses any Origin.
    const res = await fetch(`http://${host}/graphql`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operationName, query, variables }), redirect: 'error' });
    reply = (await res.json()) as typeof reply;
  } catch {
    // Only the launcher knows whether an older version's copy runs until the program is here.
    const server = await newsServerView();
    if (server?.inUse && server.state !== 'downloaded') {
      throw new NewsError('news_server_coming', 'The news server is not on this computer. Your sources and news are kept.', 'See its download on the News server page.');
    }
    throw new NewsError('store_unreachable', 'Your news server could not be reached.', 'Restart Mera News and try again.');
  }
  const err = reply.errors?.[0];
  if (err) {
    const code = typeof err.extensions?.code === 'string' ? err.extensions.code.toLowerCase().slice(0, 40) : 'store_failed';
    throw new NewsError(code, typeof err.message === 'string' ? err.message.slice(0, 500) : 'Your news server could not do that.', 'Check it and try again.');
  }
  if (!reply.data) throw new NewsError('store_unreachable', 'Your news server could not be reached.', 'Restart Mera News and try again.');
  return reply.data;
}

export async function readSources(host: string): Promise<SourcesReply> {
  const [f, s] = await Promise.all([
    askStore<{ feeds: SourcesReply['feeds'] }>(host, 'LocalFeeds', `query LocalFeeds { feeds { ${FEED} } }`),
    askStore<{ localStatus: SourcesReply['status'] }>(host, 'LocalStatus', `query LocalStatus { localStatus { ${STATUS} } }`),
  ]);
  return { feeds: f.feeds, status: s.localStatus };
}

/** The list the installed version ships, so it can be chosen from before the server is downloaded. */
function publications(): PublicationList {
  if (supervised()) {
    try {
      const list = JSON.parse(readFileSync(path.join(appPaths(appHome()).current, 'publications.json'), 'utf8')) as PublicationList;
      if (typeof list.id === 'string' && Array.isArray(list.rows)) return list;
    } catch {
      // no list in this version
    }
  }
  return { id: null, rows: [] };
}

/** `dataDir` is the plugin's own folder. */
export function createSources(services: Services, dataDir: string) {
  /** The news server's address, or the refusal when the news does not come from the one on this computer. */
  async function store(): Promise<string> {
    const host = (await services.reading.status()).dataServer.host;
    if (typeof host !== 'string' || !isOwn(`http://${host}`)) throw new NewsError('not_own_sources', 'Your news comes from Mera News.', 'Choose your own publications only when the news server is on this computer.');
    return host;
  }

  const ingest = async (host: string) => (await askStore<{ ingestNow: unknown }>(host, 'IngestNow', 'mutation IngestNow { ingestNow { queued running } }')).ingestNow;

  /** The fetch from the server's start still waits for the search model and takes new publications along: a second one would fetch everything twice. */
  async function fetchWaits(host: string): Promise<boolean> {
    if ((await newsServerView())?.everyMinutes === null) return false;
    const { localStatus } = await askStore<{ localStatus: { model: { state: string } } }>(host, 'LocalModel', 'query LocalModel { localStatus { model { state } } }');
    return ['downloading', 'loading'].includes(localStatus.model.state);
  }

  const added = () => {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(dataDir, ADDED_FILE), '', { mode: 0o600 });
  };

  return {
    reads: {
      '/api/sources/list/': async () => publications(),
      '/api/sources/': async () => readSources(await store()),
    } as Record<string, (q: URLSearchParams) => Promise<unknown>>,
    writes: {
      async '/api/sources/change/'(body) {
        const host = await store();
        const list = publications();
        if (!list.id || body.list !== list.id) throw new NewsError('list_changed', 'The list of publications changed. Reload the page.', 'Reload the page.');
        const add = body.add ?? [];
        const remove = body.remove ?? [];
        if (!Array.isArray(add) || add.length > 500 || !add.every((i) => Number.isInteger(i) && i >= 0 && i < list.rows.length)) throw bad('Choose up to 500 publications from the list.');
        if (!Array.isArray(remove) || remove.length > 200 || !remove.every((u) => typeof u === 'string' && u.length > 0 && u.length <= 2000)) throw bad('Remove up to 200 publications at a time.');
        // Added first: the store refuses a bad list whole, and by then nothing may be gone.
        let loaded = 0;
        if (add.length) {
          // Exact addresses: the one selector the server's limit of 20 does not touch.
          const only = add.map((i: number) => list.rows[i][3]);
          const r = await askStore<{ loadFeeds: { loaded: number } }>(host, 'LoadFeeds', 'mutation LoadFeeds($only: [String!]!) { loadFeeds(only: $only) { loaded created updated } }', { only });
          loaded = r.loadFeeds.loaded;
          if (loaded) added();
        }
        let removed = 0;
        if (remove.length) {
          const args = remove.map((_, i) => `$u${i}: String!`).join(', ');
          const fields = remove.map((_, i) => `r${i}: removeFeed(url: $u${i})`).join(' ');
          const r = await askStore<Record<string, boolean>>(host, 'RemoveFeeds', `mutation RemoveFeeds(${args}) { ${fields} }`, Object.fromEntries(remove.map((u, i) => [`u${i}`, u])));
          removed = Object.values(r).filter(Boolean).length;
        }
        return { added: loaded, removed };
      },
      async '/api/sources/add/'(body) {
        const a = body.address;
        if (typeof a !== 'string' || a.length < 1 || a.length > 500) throw bad('Give the address of a site or its feed, up to 500 characters.');
        const host = await store();
        const r = await askStore<{ addFeed: unknown }>(host, 'AddFeed', `mutation AddFeed($address: String!) { addFeed(address: $address) { ${FEED} } }`, { address: a });
        added();
        if (!(body.first === true && (await fetchWaits(host)))) await ingest(host);
        return { feed: r.addFeed };
      },
      async '/api/sources/fetch/'(body) {
        const host = await store();
        if (body.first === true && (await fetchWaits(host))) return { queued: true, running: false };
        return ingest(host);
      },
    } as Record<string, (body: Record<string, unknown>) => Promise<unknown>>,
  };
}

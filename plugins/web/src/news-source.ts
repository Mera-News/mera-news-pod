// Where the news comes from: the Mera News server with a key, the news server on this computer, or
// another one. A key arrives in a POST body, goes to the pod and is never returned or logged. A change
// applies when the pod restarts, which the launcher does when the website is run by it.
import type { NewsSourceChange, PodServices } from 'mera-news-pod/plugin-api';
import { NEWS_SERVER_UNSUPPORTED, appHome, appPaths, askLauncher, newsServerNeed, readLauncherState, supervised } from './app-home';
import { oneOf } from './args';
import { NewsError } from './news';

type Services = Pick<PodServices, 'newsSource'>;

/** The news server the launcher runs. Any other port of this computer is someone's own, and is `other`. */
export function isOwn(url: string): boolean {
  const { storePort } = readLauncherState(appHome());
  return storePort !== null && url === `http://127.0.0.1:${storePort}`;
}

const optional = (v: unknown, max: number): string | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.length > max) throw new NewsError('bad_input', 'This address or key is too long.', 'Check it and try again.');
  return v.trim();
};

export function createNewsSource(services: Services) {
  /** The change the body asks for, checked. */
  function changeOf(body: Record<string, unknown>): NewsSourceChange {
    if (body.kind === 'mera') {
      // No key: the saved one is used.
      if (body.apiKey === undefined) return { kind: 'mera' };
      const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      if (apiKey.length < 16 || apiKey.length > 200) throw new NewsError('bad_input', 'This is not a whole key. Copy all of it from the email.', 'Paste it again.');
      return { kind: 'mera', apiKey };
    }
    if (body.kind === 'own') {
      const { ownSources, storePort } = readLauncherState(appHome());
      if (!supervised() || !storePort) throw new NewsError('no_launcher', 'Your own news server needs Mera News installed with its one command.', 'Use the Mera News server for now.');
      // Choosing never starts the download: that is its own button.
      if (!ownSources) {
        if (newsServerNeed(appPaths(appHome()).current)) throw new NewsError('news_server_missing', 'The news server is not on this computer.', 'Download it first, then choose your own news server.');
        throw new NewsError('news_server_unsupported', ...NEWS_SERVER_UNSUPPORTED);
      }
      return { kind: 'own', url: `http://127.0.0.1:${storePort}` };
    }
    if (body.kind === 'other') {
      const url = optional(body.url, 500);
      const apiKey = optional(body.apiKey, 500);
      return { kind: 'other', ...(url !== undefined && { url }), ...(apiKey !== undefined && { apiKey }) };
    }
    throw new NewsError('bad_input', 'Choose a news server.', 'Reload the page and try again.');
  }

  const reads: Record<string, () => Promise<unknown>> = {
    async '/api/news-source/'() {
      const source = await services.newsSource.get();
      const kind = source.kind === 'own' && !isOwn(source.url) ? 'other' : source.kind;
      return { ...source, kind, supervised: supervised(), ownSources: readLauncherState(appHome()).ownSources };
    },
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/news-source/'(body) {
      const { check } = await services.newsSource.set(changeOf(body));
      return { set: true, restart: askLauncher({ meraNews: 'restart' }) ? 'now' : 'manual', ...(check && { check }) };
    },
    '/api/news-source/forget/': (body) => services.newsSource.forget(oneOf(body.which, ['mera', 'other'], 'news server')),
  };
  return { reads, writes };
}

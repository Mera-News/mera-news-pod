// Where the news comes from: Mera News with a key, or the news server on this computer. The key arrives in a
// POST body, goes to the pod and is never returned or logged. A change applies when the pod restarts,
// which the launcher does when the website is run by it.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { NEWS_SERVER_UNSUPPORTED, appHome, appPaths, askLauncher, newsServerNeed, readLauncherState, supervised } from './app-home';
import { notReady } from './args';
import { NewsError } from './news';

type Services = Pick<PodServices, 'newsSource'>;

export function createNewsSource(services: Services) {
  const reads: Record<string, () => Promise<unknown>> = {
    '/api/news-source/': async () => ({ ...(await services.newsSource.get()), supervised: supervised(), ownSources: readLauncherState(appHome()).ownSources }),
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/news-source/'(body) {
      if (body.kind === 'mera') {
        const key = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
        if (key.length < 16 || key.length > 200) throw new NewsError('bad_input', 'This key is not the right length.', 'Copy the whole key from mera.news and paste it again.');
        await services.newsSource.set({ kind: 'mera', apiKey: key });
      } else if (body.kind === 'own') {
        const { ownSources, storePort } = readLauncherState(appHome());
        if (!supervised() || !storePort) throw new NewsError('no_launcher', 'Your own sources need Mera News installed with its one command.', 'Use Mera News as the source for now.');
        // Choosing never starts the download: that is its own button.
        if (!ownSources) {
          if (newsServerNeed(appPaths(appHome()).current)) throw new NewsError('news_server_missing', 'The news server is not on this computer.', 'Download it first, then choose your own sources.');
          throw new NewsError('news_server_unsupported', ...NEWS_SERVER_UNSUPPORTED);
        }
        await services.newsSource.set({ kind: 'own', url: `http://127.0.0.1:${storePort}` });
      } else if (body.kind === 'other') {
        return notReady();
      } else {
        throw new NewsError('bad_input', 'Pick Mera News or your own sources.', 'Check it and try again.');
      }
      return { set: true, restart: askLauncher({ meraNews: 'restart' }) ? 'now' : 'manual' };
    },
    '/api/news-source/forget/': notReady,
  };
  return { reads, writes };
}

// How the news server is doing: its problems, its fetches and its size, the same for the News server
// screen, the Feed's line and the sign on Settings.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { notReady } from './args';

/** The last check lives here, so the route that makes one is here too. */
export function createNewsHealth(_services: Pick<PodServices, 'newsSource' | 'reading'>, _dataDir: string) {
  const reads: Record<string, () => Promise<unknown>> = { '/api/news-health/': notReady };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = { '/api/news-source/check/': notReady };
  return { reads, writes };
}

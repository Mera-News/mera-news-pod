// The Feed: the pod keeps each open page's order, so nothing moves under the reader. No headline is
// ever logged.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { bad, idOf, oneOf } from './args';

const MAX_IDS = 40;
const MIN_ROWS = 60;
const MAX_ROWS = 1200;

const idsOf = (v: unknown): string[] => {
  if (!Array.isArray(v) || v.length > MAX_IDS) throw bad('This list of stories could not be read.');
  return v.map((id) => idOf(id, 'story'));
};
const orNull = (v: unknown, what: string) => (v === null || v === undefined ? null : idOf(v, what));

export function createFeed(services: Pick<PodServices, 'feed'>) {
  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    '/api/feed/counts/': () => services.feed.counts(),
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/feed/'(body) {
      const session = orNull(body.session, 'page');
      const sort = oneOf(body.sort, ['picked', 'priority', 'newest'], 'order');
      const deepest = orNull(body.deepest, 'story');
      const onScreen = idsOf(body.onScreen);
      const limit = body.limit;
      if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < MIN_ROWS || limit > MAX_ROWS) throw bad(`A page holds ${MIN_ROWS} to ${MAX_ROWS} stories.`);
      return services.feed.open({ session, sort, deepest, onScreen, limit, ...(body.reset === true ? { reset: true as const } : {}) });
    },
    '/api/feed/seen/': async (body) => services.feed.seen(idsOf(body.ids)),
    '/api/feed/refresh/': () => services.feed.refresh(),
  };
  return { reads, writes };
}

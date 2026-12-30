// One article: the page, its related reports, and what the person did with it. No headline is ever
// logged.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { cursorOf, idOf, NewsError, oneOf } from './args';

/** The pod's errors are written for an assistant; these are the ones the page can meet, in its own words. */
const POD_COPY: Record<string, [string, string]> = {
  unknown_article: ['This article is not available any more.', 'Go back and reload the list.'],
  news_unavailable: ['The news server could not answer.', 'Try again in a minute.'],
  unknown_answer: ['This choice is not available any more.', 'Close the menu and open it again.'],
};
export async function inSiteWords<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    const copy = Object.hasOwn(POD_COPY, code) ? POD_COPY[code] : undefined;
    if (copy) throw new NewsError(code, copy[0], copy[1]);
    throw e;
  }
}

export const articleOf = (v: unknown) => idOf(v, 'article');

export function createArticle(services: Pick<PodServices, 'article'>) {
  const a = () => services.article;
  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    async '/api/article/'(q) {
      const id = articleOf(q.get('id'));
      return inSiteWords(() => a().get(id));
    },
    async '/api/article/visits/'(q) {
      const id = articleOf(q.get('id'));
      return inSiteWords(() => a().visits(id));
    },
    async '/api/article/related/'(q) {
      const id = articleOf(q.get('id'));
      const sort = oneOf(q.get('sort'), ['best', 'newest', 'oldest'], 'order');
      const after = cursorOf(q.get('after'));
      const from = q.get('from') ? articleOf(q.get('from')) : undefined;
      return inSiteWords(() => a().related({ id, sort, after, ...(from ? { from } : {}) }));
    },
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/article/opened/'(body) {
      const id = articleOf(body.id);
      const surface = oneOf(body.surface, ['feed', 'fact', 'story', 'saved', 'explore', 'search'], 'page');
      return inSiteWords(() => a().opened(id, surface));
    },
    async '/api/article/visited/'(body) {
      const id = articleOf(body.id);
      return inSiteWords(() => a().visited(id));
    },
  };
  return { reads, writes };
}

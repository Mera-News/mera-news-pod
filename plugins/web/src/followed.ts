// Followed stories: the list, one story's whole timeline, follow, unfollow, keep, seen, taking an
// article off a story, and what there is to follow. They are the person's own data. No title, typed
// word or search text is ever logged.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { idOf, NewsError, oneOf, textOf } from './args';

/** A followed story's search, as the pod keeps it. */
const MAX_TEXT = 80;
/** One followed from its article is searched by the whole headline. */
const MAX_HEADLINE = 500;

/** The pod's errors are written for an assistant; these are the ones the page can meet, in its own words. */
const POD_COPY: Record<string, [string, string]> = {
  unknown_story: ['You no longer follow this story.', 'Go back to the stories you follow.'],
  unknown_article: ['This article is no longer on the story.', 'Reload the story to see it as it is now.'],
  news_unavailable: ['The news server could not answer, so nothing was followed.', 'Try again in a minute.'],
  write_failed: ['The change could not be saved.', 'Try again. If it keeps failing, restart Mera News.'],
};
async function inSiteWords<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    const copy = Object.hasOwn(POD_COPY, code) ? POD_COPY[code] : undefined;
    if (copy) throw new NewsError(code, copy[0], copy[1]);
    throw e;
  }
}

export function createFollowed(services: Pick<PodServices, 'followed' | 'onboarding'>) {
  const f = () => services.followed;
  const story = (v: unknown) => idOf(v, 'story');
  const article = (v: unknown) => idOf(v, 'article');
  const words = (v: unknown, whole: boolean, what = 'What to follow') => textOf(v, 1, whole ? MAX_HEADLINE : MAX_TEXT, what);
  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    '/api/followed/': () => f().list(),
    // Marks nothing: the page posts `seen` once the reader has picked the story and it is drawn.
    '/api/followed/story/': async (q) => {
      const id = story(q.get('id'));
      return inSiteWords(() => f().page(id));
    },
    '/api/followed/ideas/': () => f().ideas(),
    '/api/followed/trending/': () => f().trending(),
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/followed/follow/'(body) {
      const from = body.fromArticleId === undefined ? undefined : article(body.fromArticleId);
      const text = words(body.text, !!from);
      const label = body.label === undefined ? undefined : words(body.label, !!from, "A story's title");
      return inSiteWords(() => f().follow({ text, ...(label ? { label } : {}), ...(from ? { fromArticleId: from } : {}) }));
    },
    async '/api/followed/unfollow/'(body) {
      const id = story(body.id);
      return inSiteWords(() => f().unfollow(id));
    },
    async '/api/followed/remove/'(body) {
      const id = story(body.id);
      const articleId = article(body.articleId);
      return inSiteWords(() => f().removeArticle(id, articleId));
    },
    async '/api/followed/keep/'(body) {
      const id = story(body.id);
      const keepFor = oneOf(body.keepFor, ['2d', '1w', '1m', 'always'], 'setting');
      return inSiteWords(() => f().setKeepFor(id, keepFor));
    },
    async '/api/followed/seen/'(body) {
      const id = body.id === undefined ? undefined : story(body.id);
      return inSiteWords(() => f().seen(id));
    },
    // POST because the typed words are private. With no AI service or no country they come back alone.
    async '/api/followed/options/'(body) {
      const headline = body.headline === true;
      const text = words(body.text, headline);
      return inSiteWords(() => services.onboarding.completeFollow(text, { headline }));
    },
  };
  return { reads, writes };
}

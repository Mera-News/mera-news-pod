// Saved articles, Activity, the Inbox and the dots on the tabs. The pod does the work; a route checks
// what it was sent. Offer ids and search words stay in bodies, never in an address.
import type { ExportRequest, PodServices } from 'mera-news-pod/plugin-api';
import { bad, boolOf, idOf, NewsError, oneOf } from './args';

/** The pod's errors are written for an assistant; these are the ones the page can meet, in its own words. */
const POD_COPY: Record<string, [string, string]> = {
  unknown_article: ['This article could not be found.', 'Refresh to try again.'],
  unknown_story: ['You no longer follow this story.', 'Go back to the stories you follow.'],
  news_unavailable: ['The news server could not answer, so nothing was saved.', 'Try again in a minute.'],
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

const LISTS = ['later', 'archive'] as const;

/** A proposal's or a change's id: it may hold a topic's words, so it is only checked for size. */
function keyOf(v: unknown): string {
  if (typeof v !== 'string' || !v || v.length > 500) throw bad('This suggestion could not be found.');
  return v;
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function exportOf(body: Record<string, unknown>): ExportRequest {
  const what = oneOf(body.what, ['saved', 'archive', 'story'], 'list');
  const { ids, labels } = body;
  if (ids !== 'all' && !Array.isArray(ids)) throw bad('Choose the articles to export.');
  if (!object(labels) || Object.values(labels).some((v) => typeof v !== 'string' || v.length > 500)) throw bad('This file could not be made.');
  return {
    what,
    ...(what === 'story' ? { storyId: idOf(body.storyId, 'story') } : {}),
    ids: ids === 'all' ? 'all' : ids.map((id) => idOf(id, 'article')),
    reasons: boolOf(body.reasons, 'Say whether to include the reason.'),
    images: boolOf(body.images, 'Say whether to include the image link.'),
    format: oneOf(body.format, ['markdown', 'json'], 'format'),
    labels: labels as Record<string, string>,
  };
}

export function createLibrary(services: Pick<PodServices, 'library' | 'activity' | 'inbox' | 'nav'>) {
  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    '/api/library/': async (q) => services.library.saved(oneOf(q.get('list') ?? 'later', LISTS, 'list')),
    '/api/activity/': async (q) => {
      const country = q.get('country');
      if (country !== null && !/^[A-Z]{3}$/.test(country)) throw bad('This country could not be found.');
      return services.activity.figures(country ? { country } : {});
    },
    '/api/activity/opened/': async (q) => {
      const day = q.get('day');
      const lang = q.get('lang');
      if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw bad('This day could not be found.');
      if (lang !== null && !/^[A-Za-z-]{2,20}$/.test(lang)) throw bad('This language could not be found.');
      return services.activity.opened({ ...(day ? { day } : {}), ...(lang ? { language: lang } : {}) });
    },
    '/api/inbox/': async () => services.inbox.list(),
    '/api/inbox/plan/': async () => services.inbox.plan(),
    '/api/nav/': async (q) => {
      const since = q.get('since');
      if (since !== null && !/^\d{1,16}$/.test(since)) throw bad('This time could not be read.');
      return services.nav.dots(since === null ? null : Number(since));
    },
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    '/api/library/group/': async (body) => services.library.setGroupBy(oneOf(body.by, ['newest', 'facts', 'priority'], 'order')),
    '/api/library/save/': async (body) => {
      const id = idOf(body.id, 'article');
      const list = oneOf(body.list, LISTS, 'list');
      return inSiteWords(() => services.library.save(id, list));
    },
    '/api/library/unsave/': async (body) => {
      const id = idOf(body.id, 'article');
      return inSiteWords(() => services.library.unsave(id));
    },
    '/api/library/export/': async (body) => {
      const request = exportOf(body);
      return inSiteWords(() => services.library.export(request));
    },
    '/api/inbox/read/': async () => services.inbox.read(),
    '/api/inbox/remove/': async (body) => services.inbox.remove(idOf(body.id, 'note')),
    '/api/inbox/answer/': async (body) => services.inbox.answer(keyOf(body.id), boolOf(body.yes, 'Say yes or no.')),
    '/api/inbox/add-back/': async (body) => services.inbox.addBack(idOf(body.id, 'note')),
    '/api/inbox/plan/': async (body) => {
      if (body.drop === true) return services.inbox.dropPlan();
      const { leaveOut, answers } = body;
      if (!Array.isArray(leaveOut) || !object(answers) || Object.values(answers).some((n) => !Number.isInteger(n) || (n as number) < 0)) throw bad('This plan could not be read.');
      return services.inbox.applyPlan({ leaveOut: leaveOut.map(keyOf), answers: answers as Record<string, number> });
    },
  };
  return { reads, writes };
}

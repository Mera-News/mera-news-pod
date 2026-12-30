// The person's facts and their topics. Nothing a person typed is ever logged or sent back beyond what
// the page shows them.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { bad, idOf, NewsError, textOf } from './args';
import { refreshHint } from './you';

const MAX_STATEMENT = 300;

/** The pod's errors are written for an assistant; these are the ones the page can meet, in its own words. */
const POD_COPY: Record<string, [string, string]> = {
  topics_pending: ['Topics for this fact are still being made.', 'Wait until they appear here, then save.'],
  unknown_fact: ['This fact is no longer saved.', 'Reload the page to see your profile as it is now.'],
};
async function inSiteWords<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const copy = POD_COPY[(e as { code?: string }).code ?? ''];
    if (copy) throw new NewsError((e as { code: string }).code, copy[0], copy[1]);
    throw e;
  }
}

export function createFacts(services: PodServices, dataDir: string) {
  /** After every change to a fact or its topics. */
  const hint = () => refreshHint(services, dataDir);

  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {};

  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/facts/'(body) {
      const statement = textOf(body.statement, 1, MAX_STATEMENT, 'A fact');
      const r = await services.profile.addFacts([statement]);
      await hint();
      const conflict = r.refused[0];
      const result = conflict ? 'conflict' : r.added[0]?.retried ? 'retried' : r.added.length ? 'added' : 'already';
      return { result, ...(conflict ? { conflictsWith: conflict.conflictsWith.statement } : {}), ...(r.localCoverageWeaker ? { localCoverageWeaker: true } : {}) };
    },
    async '/api/facts/remove/'(body) {
      const r = await services.profile.removeFacts([idOf(body.id, 'fact')]);
      await hint();
      // Only whether it went: the reply never repeats the fact or its topics.
      return { removed: r.removed.length === 1 };
    },
    async '/api/topics/'(body) {
      const factId = idOf(body.factId, 'fact');
      if (!Array.isArray(body.remove) || body.remove.length > 100) throw bad('These topics could not be found.');
      const remove = body.remove.map((id) => idOf(id, 'topic'));
      const r = await inSiteWords(() => services.profile.editTopics({ remove, reviewed: [factId] }));
      await hint();
      return { saved: true, notRemoved: r.results.filter((x) => !x.ok).length };
    },
  };

  return { reads, writes };
}

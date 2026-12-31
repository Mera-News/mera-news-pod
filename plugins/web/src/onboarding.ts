// A fact's topics and the first news, over the pod's onboarding service. Replies carry the service's named
// fields only. Bodies are never logged.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { NewsError } from './news';

const bad = (message: string) => new NewsError('bad_input', message, 'Check it and try again.');

/** The pod's errors are written for an assistant; these are the ones the page can meet, in the app's words. */
const POD_COPY: Record<string, [string, string]> = {
  write_failed: ["Couldn't save this. Try again.", 'Try again. If it keeps failing, restart Mera News.'],
  unknown_fact: ['This fact is no longer saved.', 'Add it again.'],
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

const ID = /^[\w.:-]{1,100}$/;
const id = (v: unknown, what: string) => {
  if (typeof v !== 'string' || !ID.test(v)) throw bad(`This ${what} could not be found.`);
  return v;
};
// Skill ids are paths (`facts/residence`).
const optionalSkill = (v: unknown) => {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || !/^[\w.:-]{1,100}(\/[\w.:-]{1,100}){0,3}$/.test(v)) throw bad('This topic could not be found.');
  return v;
};

export function createOnboarding(services: Pick<PodServices, 'onboarding'>) {
  const o = () => services.onboarding;
  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    '/api/onboarding/news/': () => inSiteWords(() => o().news()),
    '/api/onboarding/topics/': (q) => {
      const fact = id(q.get('fact'), 'fact');
      return inSiteWords(() => o().topics(fact));
    },
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    '/api/onboarding/topics/remove/': (b) => {
      const t = id(b.topicId, 'topic');
      return inSiteWords(() => o().removeTopic(t));
    },
    '/api/onboarding/topics/undo/': (b) => {
      const t = id(b.topicId, 'topic');
      return inSiteWords(() => o().undoRemoveTopic(t));
    },
    '/api/onboarding/topics/more/': (b) => {
      const f = id(b.factId, 'fact');
      const s = optionalSkill(b.skillId);
      return inSiteWords(() => o().moreTopics(f, s));
    },
    '/api/onboarding/topics/retry/': (b) => {
      const f = id(b.factId, 'fact');
      const s = optionalSkill(b.skillId);
      return inSiteWords(() => o().retryTopics(f, s));
    },
  };
  return { reads, writes };
}

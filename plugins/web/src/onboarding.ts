// The first-run profile steps, over the pod's onboarding service. Replies carry the service's named
// fields only. Nothing typed (a search, a fact, a story) is ever logged, and bodies are never logged.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { NewsError } from './news';

const bad = (message: string) => new NewsError('bad_input', message, 'Check it and try again.');

/** The pod's errors are written for an assistant; these are the ones the page can meet, in the app's words. */
const POD_COPY: Record<string, [string, string]> = {
  follow_failed: ["Couldn't follow that. Try another.", 'Pick another story, or try again.'],
  write_failed: ["Couldn't save this. Try again.", 'Try again. If it keeps failing, restart Mera News.'],
  unknown_fact: ['This fact is no longer saved.', 'Add it again.'],
  unknown_card: ['This suggestion has expired.', 'Write it again to get new suggestions.'],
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
/** Text of `min` to `max` characters once spaces are tidied, or null. */
const text = (v: unknown, min: number, max: number) => {
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/\s+/g, ' ');
  return t.length >= min && t.length <= max ? t : null;
};
const id = (v: unknown, what: string) => {
  if (typeof v !== 'string' || !ID.test(v)) throw bad(`This ${what} could not be found.`);
  return v;
};
const alpha2 = (v: unknown) => {
  if (typeof v !== 'string' || !/^[A-Z]{2}$/.test(v)) throw bad('This country could not be found.');
  return v;
};
const slotOf = <S extends string>(v: unknown, allowed: readonly S[]): S => {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) throw bad('This page could not be found.');
  return v as S;
};
const FOLLOW = ['follow1', 'follow2'] as const;
const FACT = ['fact1', 'fact2'] as const;
// Skill ids are paths (`facts/residence`).
const optionalSkill = (v: unknown) => {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || !/^[\w.:-]{1,100}(\/[\w.:-]{1,100}){0,3}$/.test(v)) throw bad('This topic could not be found.');
  return v;
};
// A publisher's country as the data server gives it: three letters or GLOBAL (two in older rows). The pod does not read it.
const publisherCountry = (v: unknown) => {
  if (typeof v !== 'string' || !/^(GLOBAL|[A-Z]{2,3})$/.test(v)) throw bad('This publication could not be found.');
  return v;
};

export function createOnboarding(services: Pick<PodServices, 'onboarding'>) {
  const o = () => services.onboarding;
  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    '/api/onboarding/state/': () => o().state(),
    '/api/onboarding/countries/': (q) => {
      const query = (q.get('q') ?? '').trim();
      if (query.length > 80) throw bad('That search is too long.');
      const region = q.get('region');
      if (region !== null) alpha2(region);
      return o().countries(query, region ?? undefined);
    },
    '/api/onboarding/news/': () => inSiteWords(() => o().news()),
    '/api/onboarding/hot/': () => o().hotTopics(),
    '/api/onboarding/follow-options/': (q) => {
      const t = text(q.get('q'), 2, 80);
      if (!t) throw bad('What to follow is 2 to 80 characters.');
      return o().completeFollow(t);
    },
    '/api/onboarding/fact-card/': (q) => {
      const t = text(q.get('q'), 2, 300);
      if (!t) throw bad('A fact about you is 2 to 300 characters.');
      return inSiteWords(() => o().factCard(t));
    },
    '/api/onboarding/topics/': (q) => {
      const fact = id(q.get('fact'), 'fact');
      return inSiteWords(() => o().topics(fact));
    },
    '/api/onboarding/outlets/': () => o().outlets(),
    '/api/onboarding/sources/search/': (q) => {
      const t = text(q.get('q'), 2, 200);
      if (!t) throw bad('A publication to search for is 2 to 200 characters.');
      return o().searchSources(t);
    },
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    '/api/onboarding/start/': () => o().start() as Promise<unknown>,
    // The pod checks the step name.
    '/api/onboarding/go/': (b) => {
      if (typeof b.step !== 'string' || b.step.length < 1 || b.step.length > 40) throw bad('This page could not be found.');
      return inSiteWords(() => o().go(b.step as string));
    },
    '/api/onboarding/finish/': () => inSiteWords(() => o().finish()),
    '/api/onboarding/country/': (b) => {
      const a = alpha2(b.alpha2);
      return inSiteWords(() => o().saveCountry(a));
    },
    '/api/onboarding/follow/': (b) => {
      const slot = slotOf(b.slot, FOLLOW);
      const label = text(b.label, 1, 80);
      const search = text(b.search, 1, 80);
      if (!label || !search) throw bad('A story is 1 to 80 characters.');
      return inSiteWords(() => o().follow(slot, { label, search }));
    },
    '/api/onboarding/fact/': (b) => {
      const card = id(b.card, 'suggestion');
      const option = b.option;
      if (typeof option !== 'number' || !Number.isInteger(option) || option < 0) throw bad('This option could not be found.');
      const mode = slotOf(b.mode, ['replace-or-add', 'keep-both'] as const);
      return inSiteWords(() => o().addFact(card, option, mode));
    },
    '/api/onboarding/fact/take-back/': (b) => {
      const f = id(b.factId, 'fact');
      return inSiteWords(() => o().takeBackFact(f));
    },
    '/api/onboarding/fact/confirm/': (b) => {
      const slot = slotOf(b.slot, FACT);
      const f = id(b.factId, 'fact');
      return inSiteWords(() => o().confirmFact(slot, f));
    },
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
    '/api/onboarding/sources/toggle/': (b) => {
      const publisherId = id(b.publisherId, 'publication');
      const name = text(b.name, 1, 200);
      if (!name) throw bad('This publication could not be found.');
      return inSiteWords(() => o().toggleSource({ publisherId, name, countryCode: publisherCountry(b.countryCode) }));
    },
  };
  return { reads, writes };
}

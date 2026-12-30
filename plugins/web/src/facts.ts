// The person's facts and their topics. Nothing a person typed is ever logged or sent back beyond what
// the page shows them.
import type { FactEdit, PodServices } from 'mera-news-pod/plugin-api';
import { alpha3Of, bad, boolOf, idOf, NewsError, oneOf, textOf } from './args';
import { refreshHint } from './you';

const MAX_STATEMENT = 300;
const MAX_TOPIC = 80;

/** The pod's errors are written for an assistant; these are the ones the page can meet, in its own words. */
const POD_COPY: Record<string, [string, string]> = {
  topics_pending: ['Topics for this fact are still being made.', 'Wait until they appear here, then save.'],
  unknown_fact: ['This fact is no longer saved.', 'Reload the page to see your profile as it is now.'],
  unknown_topic: ['This topic is no longer saved.', 'Reload the page to see your profile as it is now.'],
  unknown_card: ['This suggestion has expired.', 'Write it again to get new suggestions.'],
  bad_day: ['Pick a later day.', 'Choose today or a day after it.'],
  write_failed: ["Couldn't save that. Try again.", 'Try again. If it keeps failing, restart Mera News.'],
  bad_topics: ['A topic is 1 to 80 characters.', 'Check it and try again.'],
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

/** A day as typed by a date field, or null to clear it; the pod checks that it is one. */
export function dayOf(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad('This day could not be read.');
  return v;
}

const EDITS: Record<string, (v: unknown) => FactEdit> = {
  topicsAuto: (v) => ({ topicsAuto: boolOf(v, 'Say whether Mera manages topics.') }),
  addTopic: (v) => ({ addTopic: textOf(v, 1, MAX_TOPIC, 'A topic') }),
  showLess: (v) => ({ showLess: textOf(v, 1, MAX_TOPIC, 'A topic') }),
  undoShowLess: (v) => ({ undoShowLess: idOf(v, 'topic') }),
  level: (v) => ({ level: oneOf(v, ['low', 'medium', 'high'], 'level') }),
  startsAt: (v) => ({ startsAt: dayOf(v) }),
  endsAt: (v) => ({ endsAt: dayOf(v) }),
  addPlace: (v) => ({ addPlace: alpha3Of(v) }),
  removePlace: (v) => ({ removePlace: textOf(v, 1, 100, 'A place') }),
  anywhere: (v) => (v === true ? { anywhere: true } : unreadable()),
};
const unreadable = (): never => {
  throw bad('This change could not be read.');
};
/** Exactly one change at a time. */
function editOf(v: unknown): FactEdit {
  const entries = v && typeof v === 'object' ? Object.entries(v) : [];
  const [key, value] = entries.length === 1 ? entries[0] : ['', null];
  return Object.hasOwn(EDITS, key) ? EDITS[key](value) : unreadable();
}

export function createFacts(services: PodServices, dataDir: string) {
  /** After every change to a fact or its topics. */
  const hint = () => refreshHint(services, dataDir);

  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    '/api/facts/': () => services.facts.cards(),
    '/api/fact/': (q) => {
      const id = idOf(q.get('id'), 'fact');
      const sort = oneOf(q.get('sort') ?? 'priority', ['priority', 'newest'], 'order');
      return inSiteWords(() => services.facts.page(id, sort));
    },
    '/api/fact/topic/': (q) => {
      const id = idOf(q.get('id'), 'fact');
      const topic = idOf(q.get('topic'), 'topic');
      return inSiteWords(() => services.facts.topicArticles(id, topic));
    },
  };

  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/fact/edit/'(body) {
      const id = idOf(body.id, 'fact');
      const change = editOf(body.change);
      const page = await inSiteWords(() => services.facts.edit(id, change));
      await hint();
      return page;
    },
    // A POST although it only reads: the words are private and stay out of the address.
    '/api/fact/read/'(body) {
      const text = textOf(body.text, 2, MAX_STATEMENT, 'A fact about you');
      return inSiteWords(() => services.onboarding.factCard(text));
    },
    async '/api/fact/add/'(body) {
      const card = idOf(body.card, 'suggestion');
      const option = body.option;
      if (typeof option !== 'number' || !Number.isInteger(option) || option < 0) throw bad('This option could not be found.');
      const mode = oneOf(body.mode, ['replace-or-add', 'keep-both'], 'choice');
      const days = {
        ...(body.startsAt === undefined ? {} : { startsAt: dayOf(body.startsAt) }),
        ...(body.endsAt === undefined ? {} : { endsAt: dayOf(body.endsAt) }),
      };
      const added = await inSiteWords(() => services.onboarding.addFact(card, option, mode, days));
      await hint();
      return added;
    },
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

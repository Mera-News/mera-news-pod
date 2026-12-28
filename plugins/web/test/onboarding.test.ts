import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PodServices } from 'mera-news-pod/plugin-api';
import { siteLink } from '../src/link';
import { run } from './helpers';

const podError = (code: string) => Object.assign(new Error('Mentions SECRET TYPED'), { code, next: 'try again' });

function fake() {
  const calls: unknown[][] = [];
  const rec = (name: string, reply: unknown = { ok: name }) => async (...args: unknown[]) => {
    calls.push([name, ...args]);
    return reply;
  };
  const onboarding = {
    state: rec('state'),
    start: rec('start'),
    go: rec('go'),
    finish: rec('finish', { done: true }),
    countries: rec('countries', { countries: [] }),
    saveCountry: rec('saveCountry'),
    news: rec('news', { groups: [] }),
    hotTopics: rec('hotTopics'),
    completeFollow: rec('completeFollow', { options: [] }),
    follow: async (slot: string, c: unknown) => {
      calls.push(['follow', slot, c]);
      if ((c as { label: string }).label === 'Boom') throw podError('follow_failed');
      if ((c as { label: string }).label === 'Odd') throw podError('something_new');
      return { storyId: 's1' };
    },
    factCard: rec('factCard'),
    addFact: rec('addFact'),
    takeBackFact: rec('takeBackFact'),
    confirmFact: rec('confirmFact'),
    topics: rec('topics'),
    removeTopic: rec('removeTopic'),
    undoRemoveTopic: rec('undoRemoveTopic'),
    moreTopics: rec('moreTopics'),
    retryTopics: rec('retryTopics'),
    outlets: rec('outlets'),
    searchSources: rec('searchSources'),
    toggleSource: rec('toggleSource'),
  } as unknown as PodServices['onboarding'];
  return { onboarding, calls };
}

async function signedIn() {
  const { onboarding, calls } = fake();
  const r = await run({ services: { onboarding } as Partial<PodServices> });
  const code = /#c=(.+)$/.exec(siteLink(r.dataDir))![1];
  const { session } = JSON.parse((await r.session(code)).body);
  const call = async (path: string, body?: unknown) => {
    const res = await r.request({
      path,
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${session}`, ...(body === undefined ? {} : { origin: r.origin(), 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: JSON.parse(res.body || 'null') };
  };
  return { r, call, calls };
}

test('each onboarding route calls the right method with checked arguments', async () => {
  const { r, call, calls } = await signedIn();
  try {
    const cases: [string, unknown, unknown[]][] = [
      ['/api/onboarding/state/', undefined, ['state']],
      ['/api/onboarding/countries/?q=Neth&region=NL', undefined, ['countries', 'Neth', 'NL']],
      ['/api/onboarding/countries/', undefined, ['countries', '', undefined]],
      ['/api/onboarding/news/', undefined, ['news']],
      ['/api/onboarding/hot/', undefined, ['hotTopics']],
      ['/api/onboarding/follow-options/?q=Ams%20%20housing', undefined, ['completeFollow', 'Ams housing']],
      ['/api/onboarding/fact-card/?q=run+marathons', undefined, ['factCard', 'run marathons']],
      ['/api/onboarding/topics/?fact=f1', undefined, ['topics', 'f1']],
      ['/api/onboarding/outlets/', undefined, ['outlets']],
      ['/api/onboarding/sources/search/?q=guard', undefined, ['searchSources', 'guard']],
      ['/api/onboarding/start/', {}, ['start']],
      ['/api/onboarding/go/', { step: 'facts' }, ['go', 'facts']],
      ['/api/onboarding/finish/', {}, ['finish']],
      ['/api/onboarding/country/', { alpha2: 'NL' }, ['saveCountry', 'NL']],
      ['/api/onboarding/follow/', { slot: 'follow2', label: 'Housing', search: 'Amsterdam housing' }, ['follow', 'follow2', { label: 'Housing', search: 'Amsterdam housing' }]],
      ['/api/onboarding/fact/', { card: 'c1', option: 0, mode: 'keep-both' }, ['addFact', 'c1', 0, 'keep-both']],
      ['/api/onboarding/fact/take-back/', { factId: 'f1' }, ['takeBackFact', 'f1']],
      ['/api/onboarding/fact/confirm/', { slot: 'fact1', factId: 'f1' }, ['confirmFact', 'fact1', 'f1']],
      ['/api/onboarding/topics/remove/', { topicId: 't1' }, ['removeTopic', 't1']],
      ['/api/onboarding/topics/undo/', { topicId: 't1' }, ['undoRemoveTopic', 't1']],
      // Skill ids are paths, as the card's `topSkillId` gives them.
      ['/api/onboarding/topics/more/', { factId: 'f1', skillId: 'facts/residence' }, ['moreTopics', 'f1', 'facts/residence']],
      ['/api/onboarding/topics/retry/', { factId: 'f1' }, ['retryTopics', 'f1', undefined]],
      ['/api/onboarding/topics/retry/', { factId: 'f1', skillId: 'topics/residence' }, ['retryTopics', 'f1', 'topics/residence']],
      ['/api/onboarding/sources/toggle/', { publisherId: 'p1', name: 'The Guardian', countryCode: 'GB' }, ['toggleSource', { publisherId: 'p1', name: 'The Guardian', countryCode: 'GB' }]],
      // A data server publisher's country is three letters, or GLOBAL, as outlets() and searchSources() hand it on.
      ['/api/onboarding/sources/toggle/', { publisherId: 'p1', name: 'The Guardian', countryCode: 'GBR' }, ['toggleSource', { publisherId: 'p1', name: 'The Guardian', countryCode: 'GBR' }]],
      ['/api/onboarding/sources/toggle/', { publisherId: 'p2', name: 'Reuters', countryCode: 'GLOBAL' }, ['toggleSource', { publisherId: 'p2', name: 'Reuters', countryCode: 'GLOBAL' }]],
    ];
    for (const [path, body, expected] of cases) {
      calls.length = 0;
      const res = await call(path, body);
      assert.equal(res.status, 200, path);
      assert.deepEqual(calls, [expected], path);
    }
  } finally {
    await r.stop();
  }
});

test('bad onboarding input answers 400 and asks the pod nothing', async () => {
  const { r, call, calls } = await signedIn();
  try {
    const gets = ['/api/onboarding/countries/?region=nld', '/api/onboarding/follow-options/?q=a', `/api/onboarding/follow-options/?q=${'x'.repeat(81)}`, '/api/onboarding/fact-card/?q=a', `/api/onboarding/fact-card/?q=${'x'.repeat(301)}`, '/api/onboarding/topics/', '/api/onboarding/topics/?fact=a/b', '/api/onboarding/sources/search/?q=a'];
    for (const g of gets) assert.deepEqual([(await call(g)).status, g], [400, g]);
    const posts: [string, unknown][] = [
      ['/api/onboarding/country/', { alpha2: 'nl' }],
      ['/api/onboarding/country/', { alpha2: 'NLD' }],
      ['/api/onboarding/follow/', { slot: 'follow3', label: 'a', search: 'a' }],
      ['/api/onboarding/follow/', { slot: 'follow1', label: '', search: 'a' }],
      ['/api/onboarding/follow/', { slot: 'follow1', label: 'a', search: 'x'.repeat(81) }],
      ['/api/onboarding/fact/', { card: 'c1', option: 1.5, mode: 'keep-both' }],
      ['/api/onboarding/fact/', { card: 'c1', option: '1', mode: 'keep-both' }],
      ['/api/onboarding/fact/', { card: 'c1', option: 1, mode: 'both' }],
      ['/api/onboarding/fact/confirm/', { slot: 'follow1', factId: 'f1' }],
      ['/api/onboarding/fact/take-back/', {}],
      ['/api/onboarding/go/', {}],
      ['/api/onboarding/sources/toggle/', { publisherId: 'p1', name: 'x', countryCode: 'gb' }],
      ['/api/onboarding/sources/toggle/', { publisherId: 'p1', name: 'x', countryCode: 'GBRX' }],
      ['/api/onboarding/topics/more/', { factId: 'f1', skillId: '../x y' }],
    ];
    for (const [p, b] of posts) assert.deepEqual([(await call(p, b)).status, p, JSON.stringify(b)], [400, p, JSON.stringify(b)]);
    assert.deepEqual(calls, []);
  } finally {
    await r.stop();
  }
});

test('pod errors reach the page, and typed text is never logged', async () => {
  const { r, call } = await signedIn();
  try {
    const known = await call('/api/onboarding/follow/', { slot: 'follow1', label: 'Boom', search: 'SECRET TYPED' });
    assert.deepEqual([known.status, known.body.error, known.body.message], [400, 'follow_failed', "Couldn't follow that. Try another."]);
    const odd = await call('/api/onboarding/follow/', { slot: 'follow1', label: 'Odd', search: 'SECRET TYPED' });
    assert.deepEqual([odd.status, odd.body.error], [400, 'something_new']);
    await call('/api/onboarding/fact-card/?q=SECRET%20TYPED');
    assert.doesNotMatch(r.logs.join('\n'), /SECRET|TYPED/);
  } finally {
    await r.stop();
  }
});

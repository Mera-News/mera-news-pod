import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'graphql';
import * as docs from '../../src/services/onboarding-docs';
import { call, killAll, ok, startServicesPod, until, world } from './helpers';

after(killAll);

test('onboarding documents are news operations the pod passes', () => {
  const { HOST_NEWS_OPERATION_NAMES } = require('mera-news-client/dist/lib/graphql/news-operations') as { HOST_NEWS_OPERATION_NAMES: string[] };
  const names = Object.values(docs).flatMap((q) => parse(q).definitions.map((d: any) => d.name?.value));
  assert.deepEqual(names.sort(), ['GetNewsPublishers', 'PublicationProfile', 'SearchPublishers']);
  for (const name of names) assert.ok(HOST_NEWS_OPERATION_NAMES.includes(name), `${name} is a host news operation`);
});

test('onboarding with no AI service: country, a follow and a fact are saved, the model tasks fall back, and finish marks it done', async () => {
  const w = await world({ config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });

    const started = await ok(pod, 'onboarding.start');
    assert.equal(started.done, false);
    assert.equal(started.step, 'world');
    assert.ok(!started.steps.includes('notifications'));
    assert.ok(started.steps.includes('sources'));
    assert.equal(started.samples.length, 6);
    assert.equal((await call(pod, 'onboarding.go', 'nowhere')).error?.code, 'bad_input');
    assert.equal((await ok(pod, 'onboarding.go', 'country')).step, 'country');

    assert.deepEqual((await ok(pod, 'onboarding.countries', '', 'NL')).countries.map((c: any) => c.alpha3), ['NLD']);
    assert.ok((await ok(pod, 'onboarding.countries', 'nether')).countries.some((c: any) => c.alpha2 === 'NL'));
    assert.equal((await call(pod, 'onboarding.saveCountry', 'XX')).error?.code, 'bad_input');
    const { counts } = await ok(pod, 'onboarding.saveCountry', 'NL');
    assert.equal(counts.country, 'NL');
    assert.equal(counts.facts, 0, 'the country step fact is not counted as a fact');
    assert.ok((await ok(pod, 'profile.get')).facts.some((f: any) => f.statement === 'Lives in the Netherlands'));

    const hot = await ok(pod, 'onboarding.hotTopics');
    assert.equal(hot.fromMera, false);
    assert.equal(hot.loading, false);
    assert.equal(hot.rows.length, 5, 'the example stories');
    assert.deepEqual(await ok(pod, 'onboarding.hotTopics'), hot, 'rows once given stay');

    assert.deepEqual(await ok(pod, 'onboarding.completeFollow', 'Utrecht tram line'), { options: [{ label: 'Utrecht tram line', search: 'Utrecht tram line', own: true }] });
    assert.equal((await call(pod, 'onboarding.follow', 'fact1', { label: 'x', search: 'x' })).error?.code, 'bad_input');
    const { storyId } = await ok(pod, 'onboarding.follow', 'follow1', { label: 'Utrecht tram line', search: 'Utrecht tram line' });
    assert.ok(storyId);
    const afterFollow = await ok(pod, 'onboarding.state');
    assert.equal(afterFollow.counts.follows, 1);
    assert.equal(afterFollow.slots.follow1, storyId);

    const card = await ok(pod, 'onboarding.factCard', 'work as a nurse');
    assert.deepEqual(card.options, ['Work as a nurse'], 'only the typed words');
    assert.equal(card.plans.length, 1);
    assert.equal((await call(pod, 'onboarding.addFact', 'gone', 0, 'replace-or-add')).error?.code, 'unknown_card');
    assert.equal((await call(pod, 'onboarding.addFact', card.cardId, 1, 'replace-or-add')).error?.code, 'bad_input');
    const added = await ok(pod, 'onboarding.addFact', card.cardId, 0, 'replace-or-add');
    assert.deepEqual([added.outcome, added.statement], ['added', 'Work as a nurse']);
    assert.equal((await ok(pod, 'onboarding.state')).counts.facts, 1);
    assert.deepEqual(await ok(pod, 'onboarding.confirmFact', 'fact1', added.factId), { confirmed: true });
    assert.equal((await ok(pod, 'onboarding.state')).slots.fact1, added.factId);
    assert.equal((await call(pod, 'onboarding.topics', 'gone')).error?.code, 'unknown_fact');
    assert.ok(Array.isArray((await ok(pod, 'onboarding.topics', added.factId)).topics));

    const news = await ok(pod, 'onboarding.news');
    assert.deepEqual(news.groups.map((g: any) => g.kind).sort(), ['country', 'fact', 'follow', 'world']);
    assert.deepEqual((await ok(pod, 'onboarding.outlets')).outlets, [], 'the fake has no publishers for the country');

    assert.deepEqual(await ok(pod, 'onboarding.finish'), { done: true });
    await until(() => ok(pod, 'onboarding.state'), (s: any) => s.done === true, 'onboarding to be done');

    assert.equal(w.model.requests.length, 0, 'no model request');
    assert.deepEqual(pod.logs.filter((l) => /blocked request to/.test(l)), [], 'no request to any other address');
    assert.deepEqual(pod.logs.filter((l) => /nurse|tram/i.test(l)), [], 'nothing typed is logged');
  } finally {
    await w.close();
  }
});

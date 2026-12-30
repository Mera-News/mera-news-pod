import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FakeArticle } from '../../src/testing';
import type { Child } from '../boot/helpers';
import { call, killAll, ok, startServicesPod, world } from './helpers';

after(killAll);

const ARTICLES: FakeArticle[] = [{ _id: 'a1', title: 'Night trains return', publication_name: 'The Harbour Lantern', country_code: 'GBR', language_code: 'en' }];
const PLACES = [{ city: 'Amsterdam', countryCode: 'NL', region: 'North Holland' }];
const AMSTERDAM = { countryCode: 'NL', region: 'North Holland', city: 'Amsterdam', normalized: 'amsterdam' };
const LANTERN = { kind: 'publication', publisherId: 'publisher-the-harbour-lantern', name: 'The Harbour Lantern', country: 'GBR' };

const NO_AGENT = { agent: false };
const AGENT = { agent: true };
const readRow = (pod: Child, key: string) => pod.ask('internal', { file: 'prefs', fn: 'readPref', args: [key] });
const writeRow = (pod: Child, key: string, value: string) => pod.ask('internal', { file: 'prefs', fn: 'writePref', args: [key, value] });
const start = async (home: string) => {
  const pod = startServicesPod(home);
  assert.deepEqual(await pod.first, { ready: true });
  return pod;
};

test('with an AI service: six questions, what each has so far, and a saved fact or a restart stay in setup', async () => {
  const w = await world({ articles: ARTICLES, places: PLACES });
  try {
    let pod = await start(w.home);
    const first = await ok(pod, 'setup.state', NO_AGENT);
    assert.deepEqual(first, { done: false, step: 'live', steps: ['live', 'trust', 'follow', 'facts', 'feed', 'ending'], added: { live: 0, trust: 0, follow: 0, facts: 0 }, ai: true, agent: false });
    assert.equal((await ok(pod, 'setup.go', 'facts', NO_AGENT)).step, 'facts');

    await pod.ask('plantFact', { statement: 'Follows chess', status: 'done' });
    await ok(pod, 'explore.add', { kind: 'place', place: AMSTERDAM }, { setup: true });
    await ok(pod, 'explore.add', { kind: 'country', alpha2: 'BE' });
    await ok(pod, 'explore.add', LANTERN);
    await ok(pod, 'followed.follow', { text: 'Utrecht tram line' });
    assert.equal((await ok(pod, 'setup.go', 'feed', NO_AGENT)).step, 'feed');
    // One town, and Belgium: the Netherlands came with the town, and a region's tab never counts.
    const added = { live: 2, trust: 1, follow: 1, facts: 1 };
    assert.deepEqual((await ok(pod, 'setup.state', NO_AGENT)).added, added);
    assert.equal((await ok(pod, 'profile.get')).facts.length, 1, 'a place answered in setup writes no fact about home');
    await pod.ask('stop');

    pod = await start(w.home);
    const again = await ok(pod, 'setup.state', NO_AGENT);
    assert.deepEqual([again.done, again.step, again.added], [false, 'feed', added]);

    assert.deepEqual(await ok(pod, 'setup.finish', NO_AGENT), { open: 'feed' });
    assert.equal(await readRow(pod, 'onboarding_step'), null);
    assert.equal(await readRow(pod, 'startup_tab'), null);
    assert.equal((await ok(pod, 'setup.go', 'trust', NO_AGENT)).done, true, 'a tab left open does not start setup again');
    assert.equal(await readRow(pod, 'onboarding_step'), null);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('with only an AI app, or neither: fewer questions, one with nothing to answer is passed, and neither lands on Explore', async () => {
  const w = await world({ config: { ai: undefined } });
  try {
    const pod = await start(w.home);
    const neither = await ok(pod, 'setup.state', NO_AGENT);
    assert.deepEqual([neither.steps, neither.ai, neither.agent], [['live', 'trust', 'follow', 'ending'], false, false]);
    const agent = await ok(pod, 'setup.state', AGENT);
    assert.deepEqual([agent.steps, agent.agent], [['live', 'trust', 'follow', 'facts', 'ending'], true]);
    assert.equal((await ok(pod, 'setup.go', 'facts', NO_AGENT)).step, 'ending');
    assert.equal((await ok(pod, 'setup.go', 'feed', AGENT)).step, 'ending');
    assert.equal((await call(pod, 'setup.go', 'notifications', AGENT)).error?.code, 'bad_input');
    assert.deepEqual(await ok(pod, 'setup.finish', AGENT), { open: 'feed' });
    assert.deepEqual(await ok(pod, 'setup.finish', NO_AGENT), { open: 'explore' });
    assert.equal((await ok(pod, 'settings.prefs')).startupTab, 'explore');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a step an older version stored is mapped, and an install that has facts and no mark stays done', async () => {
  const w = await world();
  try {
    const pod = await start(w.home);
    for (const [stored, step] of [['sources', 'trust'], ['followIntro', 'follow'], ['notifications', 'ending'], ['bogus', 'live'], ['feed', 'ending']]) {
      await writeRow(pod, 'onboarding_step', stored);
      assert.equal((await ok(pod, 'setup.state', NO_AGENT)).step, step, stored);
    }
    await pod.ask('stop');
  } finally {
    await w.close();
  }
  const old = await world();
  try {
    const pod = await start(old.home);
    await pod.ask('plantFact', { statement: 'Follows chess', status: 'done' });
    assert.equal((await ok(pod, 'setup.state', NO_AGENT)).done, true);
    await pod.ask('stop');
  } finally {
    await old.close();
  }
});

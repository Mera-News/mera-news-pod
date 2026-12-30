import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleServices, signedIn } from './helpers';

const ASK = { session: null, sort: 'picked', deepest: null, onScreen: [], limit: 60 };

test('the Feed routes pass only checked fields to the pod, and log no headline', async () => {
  const calls: unknown[][] = [];
  const base = sampleServices();
  const note =
    <A extends unknown[], T>(name: string, fn: (...args: A) => T) =>
    (...args: A) => (calls.push([name, ...args]), fn(...args));
  const { feed } = base;
  const { r, get, post } = await signedIn({
    services: sampleServices({ feed: { open: note('open', feed.open), seen: note('seen', feed.seen), counts: note('counts', feed.counts), refresh: note('refresh', feed.refresh) } }),
  });
  try {
    assert.equal((await r.request({ path: '/api/feed/', method: 'POST', headers: { origin: r.origin(), 'content-type': 'application/json' }, body: JSON.stringify(ASK) })).status, 401, 'no session, no Feed');

    const page = await post('/api/feed/', ASK);
    assert.equal(page.status, 200);
    assert.equal(page.body.state, 'ready');
    assert.equal((await post('/api/feed/', { ...ASK, session: 's-1', deepest: 'a1', onScreen: ['a1'], limit: 1200, reset: true, extra: 'no' })).status, 200);
    assert.deepEqual(calls, [
      ['open', ASK],
      ['open', { session: 's-1', sort: 'picked', deepest: 'a1', onScreen: ['a1'], limit: 1200, reset: true }],
    ]);

    calls.length = 0;
    for (const bad of [{ sort: 'mera' }, { limit: 59 }, { limit: 1201 }, { limit: 60.5 }, { limit: '60' }, { onScreen: Array(41).fill('a') }, { onScreen: 'a1' }, { onScreen: ['a b'] }, { session: '../x' }, { deepest: 7 }]) {
      assert.equal((await post('/api/feed/', { ...ASK, ...bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await post('/api/feed/seen/', { ids: Array(41).fill('a') })).status, 400);
    assert.equal((await post('/api/feed/seen/', {})).status, 400);
    assert.deepEqual(calls, [], 'a refused request asks the pod nothing');

    assert.equal((await post('/api/feed/seen/', { ids: ['a1', 'a2'] })).status, 200);
    assert.equal((await get('/api/feed/counts/')).body.published, 184_230);
    assert.deepEqual((await post('/api/feed/refresh/')).body, { started: true });
    assert.deepEqual(calls, [['seen', ['a1', 'a2']], ['counts'], ['refresh']]);

    const title = (page.body.rows.find((x: { kind: string }) => x.kind === 'card') as { article: { title: string } }).article.title;
    assert.ok(!r.logs.join('\n').includes(title));
  } finally {
    await r.stop();
  }
});

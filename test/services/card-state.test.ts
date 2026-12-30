import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { killAll, startServicesPod, world } from './helpers';

after(killAll);

test('a card is seen once and stays opened, marks made at once all stay, and old ones go', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const mark = (fn: string, ...args: unknown[]) => pod.ask('internal', { file: 'card-state', fn, args });
    const states = () => pod.ask('internal', { file: 'card-state', fn: 'readCardStates' });
    const row = (id: string, stableClusterId: string | null = null, storyKey: string | null = null) => ({ id, stableClusterId, storyKey });
    const setting = (fn: string, ...args: unknown[]) => pod.ask('client', { file: 'database/services/setting-service', fn, args });

    await setting('setSetting', 'feed_card_state_v1', JSON.stringify({ states: { gone: ['v', Date.now() - 31 * 86_400_000], kept: ['v', Date.now() - 86_400_000] } }));
    // Two tabs at once: neither mark is lost.
    await Promise.all([mark('markSkipped', [row('a', 'c1', 'k1'), row('b')]), mark('markViewed', 'c', ['c2', 'sk:k2']), mark('markSkipped', [row('d')])]);
    let s = await states();
    assert.deepEqual(Object.keys(s).sort(), ['a', 'b', 'c', 'd', 'kept']);
    assert.deepEqual([s.a.state, s.a.keys, s.b.keys, s.c.state, s.c.keys], ['skipped', ['c1', 'sk:k1'], undefined, 'viewed', ['c2', 'sk:k2']]);

    const first = s.a.at;
    await new Promise((r) => setTimeout(r, 5));
    await mark('markSkipped', [row('a'), row('c')]);
    s = await states();
    assert.equal(s.a.at, first, 'the first time it was seen counts');
    assert.equal(s.c.state, 'viewed', 'an opened card is never only seen again');
    await mark('markViewed', 'a', ['c1']);
    assert.equal((await states()).a.state, 'viewed');
    assert.match((await setting('getSetting', 'feed_card_state_v1')) as string, /^\{"states":\{/, 'the row the app reads');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

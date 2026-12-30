import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleServices, signedIn } from './helpers';

test('publication page: by id or by name and country, its articles and history, bad addresses, pod errors in site words', async () => {
  const calls: unknown[] = [];
  const sample = sampleServices();
  const note = <T>(reply: (q: any) => Promise<T>) => async (q: any) => (calls.push(q), reply(q));
  const { r, get } = await signedIn({
    services: sampleServices({
      publications: {
        page: note(sample.publications.page),
        articles: note(async (q) => {
          if (q.publisherId === 'down') throw Object.assign(new Error('The news server could not answer.'), { code: 'news_unavailable', next: 'try again in a minute' });
          return sample.publications.articles(q);
        }),
        history: note(sample.publications.history),
      },
    }),
  });
  try {
    assert.equal((await get('/api/publication/?id=p1')).body.known, true);
    assert.equal((await get('/api/publication/?name=The%20Harbour%20Lantern&country=GBR')).status, 200);
    assert.equal((await get('/api/publication/?name=Quay%20Notes')).status, 200);
    assert.equal((await get('/api/publication/articles/?id=p1&sort=headlines&after=cur')).status, 200);
    assert.equal((await get('/api/publication/history/?name=Quay%20Notes')).status, 200);
    assert.deepEqual(calls, [
      { publisherId: 'p1' },
      { name: 'The Harbour Lantern', country: 'GBR' },
      { name: 'Quay Notes', country: null },
      { publisherId: 'p1', sort: 'headlines', after: 'cur' },
      { publisherId: null, name: 'Quay Notes', country: null },
    ]);

    for (const bad of ['/api/publication/', '/api/publication/?id=a%20b', '/api/publication/?name=x&country=nl', `/api/publication/?name=${'x'.repeat(201)}`, '/api/publication/articles/', '/api/publication/articles/?id=p1&sort=old']) {
      assert.equal((await get(bad)).status, 400, bad);
    }
    assert.equal(calls.length, 5, 'nothing is asked for a bad address');
    const down = await get('/api/publication/articles/?id=down');
    assert.deepEqual([down.status, down.body.error, down.body.next], [400, 'news_unavailable', 'Try again in a minute.']);
  } finally {
    await r.stop();
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleServices, signedIn } from './helpers';

test('search: the words go in a request body, never into an error or the log', async () => {
  const calls: unknown[][] = [];
  const sample = sampleServices();
  const { r, get, post } = await signedIn({
    services: sampleServices({
      explore: {
        search: async (text, after) => {
          calls.push([text, after]);
          if (text === 'quetzal down') throw Object.assign(new Error('quetzal down failed'), { code: 'search_failed', next: 'try again' });
          return sample.explore.search(text, after);
        },
      },
    }),
  });
  try {
    assert.ok((await post('/api/search/', { text: '  quetzal   bridge ' })).body.items.length);
    await post('/api/search/', { text: 'quetzal', after: 'eyJvZmZzZXQiOjI1fQ==' });
    assert.deepEqual(calls, [
      ['quetzal bridge', null],
      ['quetzal', 'eyJvZmZzZXQiOjI1fQ=='],
    ]);
    const failed = await post('/api/search/', { text: 'quetzal down' });
    assert.deepEqual([failed.status, failed.body.error, failed.body.message], [400, 'search_failed', 'Search is unavailable right now.']);
    const long = await post('/api/search/', { text: 'quetzal'.repeat(40) });
    assert.equal(long.body.error, 'bad_input');
    assert.equal((await post('/api/search/', {})).status, 400);
    assert.equal((await get('/api/search/?q=quetzal')).status, 405, 'no words in an address');
    assert.doesNotMatch(JSON.stringify([failed.body, long.body]) + r.logs.join('\n'), /quetzal/);
    assert.equal(calls.length, 3);
  } finally {
    await r.stop();
  }
});

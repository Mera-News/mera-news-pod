import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleServices, signedIn } from './helpers';

test('the article routes check their fields, say what went wrong in the site’s words, and log no headline', async () => {
  const calls: unknown[][] = [];
  const base = sampleServices();
  const { article } = base;
  const { r, get, post } = await signedIn({
    services: sampleServices({
      article: {
        get: async (id) => {
          calls.push(['get', id]);
          if (id === 'gone') throw Object.assign(new Error('for an assistant'), { code: 'unknown_article' });
          return article.get(id);
        },
        visits: async (id) => (calls.push(['visits', id]), article.visits(id)),
        related: async (q) => (calls.push(['related', q]), article.related(q)),
        opened: async (id, surface) => (calls.push(['opened', id, surface]), { ok: true }),
        visited: async (id) => (calls.push(['visited', id]), { ok: true }),
      },
    }),
  });
  try {
    assert.equal((await r.request({ path: '/api/article/?id=a1' })).status, 401, 'no session, no article');
    const page = await get('/api/article/?id=a1');
    assert.equal(page.body.kind, 'pick');
    assert.equal((await get('/api/article/visits/?id=a1')).body.count, 3);
    assert.equal((await get('/api/article/related/?id=a1&sort=best')).status, 200);
    assert.equal((await get('/api/article/related/?id=a1&sort=oldest&after=abc%3D&from=a2')).status, 200);
    assert.equal((await post('/api/article/opened/', { id: 'a1', surface: 'search' })).status, 200);
    assert.equal((await post('/api/article/visited/', { id: 'a1' })).status, 200);
    assert.deepEqual(calls, [
      ['get', 'a1'],
      ['visits', 'a1'],
      ['related', { id: 'a1', sort: 'best', after: null }],
      ['related', { id: 'a1', sort: 'oldest', after: 'abc=', from: 'a2' }],
      ['opened', 'a1', 'search'],
      ['visited', 'a1'],
    ]);

    calls.length = 0;
    for (const path of ['/api/article/', '/api/article/?id=a%20b', `/api/article/?id=${'x'.repeat(101)}`, '/api/article/visits/?id=', '/api/article/related/?id=a1', '/api/article/related/?id=a1&sort=top', '/api/article/related/?id=a1&sort=best&from=%2F', '/api/article/related/?id=a1&sort=best&after=a%20b']) {
      assert.equal((await get(path)).status, 400, path);
    }
    assert.equal((await post('/api/article/opened/', { id: 'a1', surface: 'menu' })).status, 400);
    assert.equal((await post('/api/article/visited/', {})).status, 400);
    assert.deepEqual(calls, [], 'a refused request asks the pod nothing');

    const gone = await get('/api/article/?id=gone');
    assert.deepEqual([gone.status, gone.body.error, gone.body.message], [400, 'unknown_article', 'This article is not available any more.']);
    assert.ok(!r.logs.join('\n').includes(page.body.article.title));
  } finally {
    await r.stop();
  }
});

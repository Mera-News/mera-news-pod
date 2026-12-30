import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleServices, signedIn } from './helpers';

test('the feedback routes check their fields and log nothing the person was asked about', async () => {
  const calls: unknown[][] = [];
  const base = sampleServices();
  const { feedback } = base;
  const { r, get, post } = await signedIn({
    services: sampleServices({
      feedback: {
        open: async (id) => (calls.push(['open', id]), feedback.open(id)),
        answer: async (id, a) => {
          calls.push(['answer', id, a]);
          if (a.leaf === 'gone') throw Object.assign(new Error('for an assistant'), { code: 'unknown_answer' });
          return feedback.answer(id, a);
        },
        close: async (id) => (calls.push(['close', id]), feedback.close(id)),
      },
    }),
  });
  try {
    assert.equal((await r.request({ path: '/api/feedback/?id=a1' })).status, 401);
    const view = await get('/api/feedback/?id=a1');
    assert.equal(view.body.because, 'Lives in Amsterdam');
    assert.equal((await post('/api/feedback/answer/', { id: 'a1', leaf: 'wrong_place', path: ['wrong_place', 'NL'], value: 'NL' })).status, 200);
    assert.equal((await post('/api/feedback/answer/', { id: 'a1', leaf: 'paywall', path: ['publication_issue', 'paywall'] })).status, 200);
    assert.equal((await post('/api/feedback/close/', { id: 'a1' })).body.changed, 1);
    assert.deepEqual(calls, [
      ['open', 'a1'],
      ['answer', 'a1', { leaf: 'wrong_place', path: ['wrong_place', 'NL'], value: 'NL' }],
      ['answer', 'a1', { leaf: 'paywall', path: ['publication_issue', 'paywall'] }],
      ['close', 'a1'],
    ]);

    calls.length = 0;
    assert.equal((await get('/api/feedback/')).status, 400);
    for (const bad of [{ leaf: 'a b' }, { path: [] }, { path: 'x' }, { path: Array(5).fill('a') }, { path: [1] }, { value: 'Lives in Utrecht' }, { id: '' }]) {
      assert.equal((await post('/api/feedback/answer/', { id: 'a1', leaf: 'paywall', path: ['paywall'], ...bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await post('/api/feedback/close/', {})).status, 400);
    assert.deepEqual(calls, [], 'a refused request asks the pod nothing');

    const gone = await post('/api/feedback/answer/', { id: 'a1', leaf: 'gone', path: ['gone'] });
    assert.deepEqual([gone.status, gone.body.error], [400, 'unknown_answer']);
    assert.ok(!r.logs.join('\n').includes('Amsterdam'));
  } finally {
    await r.stop();
  }
});

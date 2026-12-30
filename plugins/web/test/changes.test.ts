import assert from 'node:assert/strict';
import { test } from 'node:test';
import { samples } from './fixtures/replies';
import { sampleServices, signedIn } from './helpers';

test('the changes are listed, and one is taken back by its id', async () => {
  const calls: unknown[][] = [];
  const list = samples().get['/api/changes/'];
  const services = sampleServices({
    changes: {
      list: async () => (calls.push(['list']), list),
      undo: async (id) => {
        calls.push(['undo', id]);
        if (id === 'gone') throw Object.assign(new Error('x'), { code: 'revert_failed', next: 'call changes.list' });
        return { ok: true };
      },
    },
  });
  const { r, get, post } = await signedIn({ services });
  try {
    assert.deepEqual((await get('/api/changes/')).body, list);
    assert.deepEqual((await post('/api/changes/undo/', { id: 'c1' })).body, { ok: true });
    const gone = await post('/api/changes/undo/', { id: 'gone' });
    assert.deepEqual([gone.status, gone.body.message], [400, "This change can't be reverted right now."]);
    assert.equal((await post('/api/changes/undo/', { id: '../x' })).status, 400);
    assert.deepEqual(calls, [['list'], ['undo', 'c1'], ['undo', 'gone']]);
  } finally {
    await r.stop();
  }
});

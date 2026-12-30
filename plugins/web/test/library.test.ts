import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleServices, signedIn } from './helpers';

test('library, activity, inbox and nav routes: what is passed on and what is refused', async () => {
  const calls: unknown[][] = [];
  const seen =
    (name: string, reply: unknown = { ok: true }) =>
    async (...args: unknown[]) => (calls.push([name, ...args]), reply as never);
  const services = sampleServices({
    library: { saved: seen('saved'), setGroupBy: seen('group'), save: seen('save'), export: seen('export') },
    activity: { opened: seen('opened') },
    inbox: { answer: seen('answer'), applyPlan: seen('apply'), dropPlan: seen('drop') },
    nav: { dots: seen('dots') },
  });
  services.library.unsave = async () => {
    throw Object.assign(new Error('for an assistant'), { code: 'unknown_article' });
  };
  const s = await signedIn({ services });
  try {
    await s.get('/api/library/');
    await s.get('/api/library/?list=archive');
    await s.get('/api/activity/opened/?day=2026-01-02&lang=nl');
    await s.get('/api/nav/');
    await s.get('/api/nav/?since=1767323045000');
    await s.post('/api/library/group/', { by: 'facts' });
    await s.post('/api/library/save/', { id: 'a1', list: 'later' });
    const file = { what: 'story', storyId: 'ts1', ids: ['a1'], reasons: true, images: false, format: 'json', labels: { docExported: 'Exported' } };
    await s.post('/api/library/export/', { ...file, extra: 'dropped' });
    await s.post('/api/inbox/answer/', { id: 'stale_topic:some topic', yes: false });
    await s.post('/api/inbox/plan/', { leaveOut: ['publication_pref:De Krant'], answers: { x: 1 } });
    await s.post('/api/inbox/plan/', { drop: true });
    assert.deepEqual(calls, [
      ['saved', 'later'],
      ['saved', 'archive'],
      ['opened', { day: '2026-01-02', language: 'nl' }],
      ['dots', null],
      ['dots', 1767323045000],
      ['group', 'facts'],
      ['save', 'a1', 'later'],
      ['export', file],
      ['answer', 'stale_topic:some topic', false],
      ['apply', { leaveOut: ['publication_pref:De Krant'], answers: { x: 1 } }],
      ['drop'],
    ]);

    calls.length = 0;
    for (const path of ['/api/library/?list=all', '/api/activity/opened/?day=today', '/api/activity/opened/?lang=x%20y', '/api/nav/?since=soon']) {
      assert.equal((await s.get(path)).status, 400, path);
    }
    for (const [path, body] of [
      ['/api/library/save/', { id: 'a b', list: 'later' }],
      ['/api/library/save/', { id: 'a1', list: 'bin' }],
      ['/api/library/export/', { ...file, what: 'checks' }],
      ['/api/library/export/', { ...file, ids: 'some' }],
      ['/api/library/export/', { ...file, storyId: undefined }],
      ['/api/library/export/', { ...file, labels: { a: 1 } }],
      ['/api/inbox/answer/', { id: 'x'.repeat(501), yes: true }],
      ['/api/inbox/answer/', { id: 'x' }],
      ['/api/inbox/plan/', { leaveOut: [], answers: { x: -1 } }],
      ['/api/inbox/plan/', {}],
    ] as const) {
      assert.equal((await s.post(path, body)).status, 400, `${path} ${JSON.stringify(body).slice(0, 80)}`);
    }
    assert.deepEqual(calls, [], 'a refused request reaches no service');

    const gone = await s.post('/api/library/unsave/', { id: 'a1' });
    assert.equal(gone.status, 400);
    assert.equal(gone.body.message, 'This article could not be found.');
  } finally {
    await s.r.stop();
  }
});

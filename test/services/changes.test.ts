import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, killAll, ok, startServicesPod, until, world } from './helpers';

after(killAll);

test('a change is listed in words, undone once, and the undo is listed too', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true);
    await until(() => pod.ask('readsRunning'), (running) => running === false, 'the first read to end');
    const fact = await pod.ask('plantFact', { statement: 'Follows chess', status: 'done', topics: [] });
    assert.deepEqual(await ok(pod, 'changes.list'), { changes: [] });
    await ok(pod, 'facts.edit', fact.id, { addPlace: 'NLD' });

    const [change] = (await ok(pod, 'changes.list')).changes;
    assert.deepEqual(change.text, { key: 'personaAudit.summary.placesSet', vars: { name: 'Follows chess' } });
    assert.deepEqual([change.source, change.undone, change.canUndo], ['user', false, true]);
    assert.ok(Date.parse(change.at));

    assert.deepEqual(await ok(pod, 'changes.undo', change.id), { ok: true });
    const [undo, undone] = (await ok(pod, 'changes.list')).changes;
    assert.deepEqual([undone.id, undone.undone, undone.canUndo, undo.canUndo], [change.id, true, false, false]);
    assert.deepEqual(undo.text, {
      key: 'personaAudit.summary.undone',
      vars: { name: 'Follows chess', change: 'Follows chess', changeKey: 'personaAudit.summary.placesSet' },
    });
    assert.deepEqual((await ok(pod, 'facts.page', fact.id, 'priority')).places, [], 'the undo took the place back');
    for (const id of [change.id, undo.id, 'gone']) assert.equal((await call(pod, 'changes.undo', id)).error?.code, 'revert_failed', id);
  } finally {
    await w.close();
  }
});

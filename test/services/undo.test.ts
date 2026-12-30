import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { drop, dropAllUndo, hold, undo } from '../../src/services/undo';

const expired = { code: 'expired', message: 'Undo is no longer available.' };

test('a change is taken back once, and only while its token is held', async () => {
  let taken = 0;
  const token = hold(() => taken++);
  // Two clicks at once: the change is taken back one time.
  const both = await Promise.allSettled([undo.run(token), undo.run(token)]);
  assert.deepEqual(both.map((r) => r.status), ['fulfilled', 'rejected']);
  assert.equal(taken, 1);
  await assert.rejects(undo.run(token), expired);
  await assert.rejects(undo.run('nothing'), expired);

  const dropped = hold(() => taken++);
  drop(dropped);
  await assert.rejects(undo.run(dropped), expired);
  const cleared = hold(() => taken++);
  dropAllUndo();
  await assert.rejects(undo.run(cleared), expired);
  assert.equal(taken, 1);
});

test('a token lasts 10 minutes, or as long as it was given', async () => {
  mock.timers.enable({ apis: ['Date'] });
  try {
    const [long, short, last] = [hold(() => {}), hold(() => {}, { ttlMs: 55_000 }), hold(() => {})];
    mock.timers.tick(54_999);
    const inTime = hold(() => {}, { ttlMs: 1 });
    assert.deepEqual(await undo.run(inTime), { ok: true });
    mock.timers.tick(1);
    await assert.rejects(undo.run(short), expired);
    mock.timers.tick(544_999);
    assert.deepEqual(await undo.run(long), { ok: true });
    mock.timers.tick(1);
    await assert.rejects(undo.run(last), expired);
  } finally {
    mock.timers.reset();
  }
});

import assert from 'node:assert/strict';
import http from 'node:http';
import { mock, test } from 'node:test';
import type { PodServices } from 'mera-news-pod/plugin-api';
import { HEARTBEAT_MS } from '../src/events';
import { sampleServices, signedIn } from './helpers';

const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setImmediate(() => setImmediate(r)));
  assert.ok(ok(), what);
};

test('the change stream sends a line at once, one per change, an empty line every 15 s, and stops listening when the page goes', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  const listeners = new Set<() => void>();
  const { r, headers } = await signedIn({ services: sampleServices({ events: { on: ((_e: string, fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn))) as PodServices['events']['on'] } }) });
  try {
    let text = '';
    const req = http.get({ host: '127.0.0.1', port: r.port(), path: '/api/events/', headers }, (res) => {
      assert.equal(res.headers['content-type'], 'application/x-ndjson');
      res.on('data', (c) => (text += c));
    });
    req.on('error', () => {});
    await until(() => text === '{"changed":0}\n', 'a first line');
    for (const fn of listeners) fn();
    await until(() => text === '{"changed":0}\n{"changed":1}\n', 'one line for one change');
    mock.timers.tick(HEARTBEAT_MS);
    await until(() => text.endsWith('}\n\n'), 'the heartbeat');
    req.destroy();
    await until(() => listeners.size === 0, 'nothing is left listening');
  } finally {
    mock.timers.reset();
    await r.stop();
  }
});

test('the change stream needs a session', async () => {
  const { r } = await signedIn({ services: sampleServices() });
  try {
    assert.equal((await r.request({ path: '/api/events/' })).status, 401);
  } finally {
    await r.stop();
  }
});

test('"Sign out every tab" ends the streams that are already open', async () => {
  const { r, headers, post } = await signedIn({ services: sampleServices() });
  try {
    const open = (path: string) =>
      new Promise<{ ended: () => boolean }>((resolve) => {
        const req = http.get({ host: '127.0.0.1', port: r.port(), path, headers }, (res) => {
          let ended = false;
          res.on('error', () => {});
          res.on('close', () => (ended = true));
          res.once('data', () => resolve({ ended: () => ended }));
        });
        req.on('error', () => {});
      });
    const streams = [await open('/api/events/'), await open('/api/chat/stream/')];
    assert.equal((await post('/api/sign-out/', {})).status, 200);
    await until(() => streams.every((s) => s.ended()), 'both streams ended');
  } finally {
    await r.stop();
  }
});

test('undo passes the token on, and an old one answers in words', async () => {
  const given: string[] = [];
  const { r, post } = await signedIn({
    services: sampleServices({
      undo: {
        run: async (token) => {
          given.push(token);
          if (token === 'old') throw Object.assign(new Error('Undo is no longer available.'), { code: 'expired', next: 'make the change by hand' });
          return { ok: true };
        },
      },
    }),
  });
  try {
    assert.deepEqual(await post('/api/undo/', { undo: 't1' }), { status: 200, body: { ok: true } });
    assert.deepEqual(await post('/api/undo/', { undo: 'old' }), { status: 400, body: { error: 'expired', message: 'Undo is no longer available.', next: 'make the change by hand' } });
    assert.equal((await post('/api/undo/', { undo: 7 })).status, 400);
    assert.deepEqual(given, ['t1', 'old']);
  } finally {
    await r.stop();
  }
});

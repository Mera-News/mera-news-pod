import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { sampleServices, signedIn, type Over } from './helpers';
import { samples } from './fixtures/replies';

/** The website on the sample services, with every call to the ones a test names recorded. */
async function open(over: (seen: unknown[]) => Over = () => ({})) {
  const seen: unknown[] = [];
  // No launcher: a change that needs a restart is the person's to make.
  process.env.MERA_NEWS_APP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'web-app-'));
  const services = sampleServices(over(seen));
  return { ...(await signedIn({ services })), seen };
}

test('the settings reads answer what the pod holds', async () => {
  const s = samples();
  const { r, get, seen } = await open((seen) => ({ settings: { table: async (key, after) => (seen.push([key, after]), s.get['/api/data/table/']) } }));
  try {
    for (const p of ['/api/setup/', '/api/prefs/', '/api/notify/', '/api/data/'] as const) assert.deepEqual(Object.keys((await get(p)).body), Object.keys(s.get[p]), p);
    assert.equal((await get('/api/data/table/?key=facts')).status, 200);
    assert.equal((await get('/api/data/table/?key=facts&after=f1')).status, 200);
    assert.deepEqual(seen, [['facts', null], ['facts', 'f1']]);
    assert.equal((await get('/api/data/table/')).status, 400);
    assert.equal((await get('/api/data/table/?key=facts&after=a%20b')).status, 400);
  } finally {
    await r.stop();
  }
});

test('each write reaches the pod with checked arguments, and a bad one never does', async () => {
  const s = samples();
  const note = 'The last 30 days.';
  const { r, post, seen } = await open((seen) => ({
    setup: { go: async (step, o) => (seen.push(['go', step, o]), s.post['/api/setup/go/']), finish: async (o) => (seen.push(['finish', o]), { open: 'feed' }) },
    settings: {
      setPrefs: async (c) => (seen.push(['prefs', c]), s.post['/api/prefs/']),
      setNotify: async (c) => (seen.push(['notify', c]), { set: true }),
      exportHistory: async (n) => (seen.push(['export', n]), s.post['/api/data/export/']),
      clear: async (w) => (seen.push(['clear', w]), { ok: true }),
    },
    reading: { set: async (c) => (seen.push(['reading', c]), s.post['/api/reading/'] as never), readNow: async () => 'busy' },
  }));
  try {
    await post('/api/setup/go/', { step: 'trust' });
    assert.deepEqual((await post('/api/setup/finish/')).body, { open: 'feed' });
    await post('/api/prefs/', { startupTab: 'library', autoInsert: false, extra: 1 });
    assert.deepEqual((await post('/api/notify/', { ntfy: { on: true, url: ' https://ntfy.example/t ' }, webhook: { on: false } })).body, { set: true, restart: 'manual' });
    await post('/api/data/export/', { windowNote: note });
    await post('/api/data/clear/', { what: 'feed' });
    const status = (await post('/api/reading/', { paused: true, everyMinutes: 30 })).body;
    assert.equal(status.agent, false);
    assert.ok(status.firstRun.setup);
    assert.deepEqual((await post('/api/reading/now/')).body, { result: 'busy' });
    assert.deepEqual(seen, [
      ['go', 'trust', { agent: false }],
      ['finish', { agent: false }],
      ['prefs', { startupTab: 'library', autoInsert: false }],
      ['notify', { ntfy: { on: true, url: 'https://ntfy.example/t' }, webhook: { on: false } }],
      ['export', note],
      ['clear', 'feed'],
      ['reading', { paused: true, everyMinutes: 30 }],
    ]);
    const bad: [string, object][] = [
      ['/api/setup/go/', { step: 'notifications' }],
      ['/api/prefs/', { startupTab: 'you' }],
      ['/api/prefs/', { minimap: 'yes' }],
      ['/api/notify/', { ntfy: { url: 'https://ntfy.example/t' } }],
      ['/api/notify/', { webhook: { on: true, url: 7 } }],
      ['/api/data/export/', {}],
      ['/api/data/clear/', { what: 'all' }],
      ['/api/reading/', { everyMinutes: 4 }],
      ['/api/reading/', { everyMinutes: 1441 }],
      ['/api/reading/', { paused: 'no' }],
    ];
    for (const [p, body] of bad) assert.equal((await post(p, body)).status, 400, `${p} ${JSON.stringify(body)}`);
    assert.equal(seen.length, 7);
    assert.ok(!r.logs.some((l) => l.includes('ntfy.example')));
  } finally {
    await r.stop();
  }
});

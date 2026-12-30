import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, test } from 'node:test';
import type { PodServices } from 'mera-news-pod/plugin-api';
import { siteLink } from '../src/link';
import { run, STATUS } from './helpers';

export const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'web-ws-b-'));

async function signedIn(services: Partial<PodServices>, before?: (dataDir: string) => void, status?: () => Promise<any>) {
  const r = await run({ services, before, status });
  const code = /#c=(.+)$/.exec(siteLink(r.dataDir))![1];
  const { session } = JSON.parse((await r.session(code)).body);
  const auth = { authorization: `Bearer ${session}` };
  const call = async (p: string, method: string, body?: unknown) => {
    const res = await r.request({ path: p, method, headers: { ...auth, ...(method === 'POST' ? { origin: r.origin(), 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: JSON.parse(res.body || 'null'), raw: res.body };
  };
  return { r, get: (p: string) => call(p, 'GET'), post: (p: string, b: unknown = {}) => call(p, 'POST', b) };
}

/** Env and process.send put back after each test. */
const saved = { home: process.env.MERA_NEWS_APP_HOME, launcher: process.env.MERA_NEWS_LAUNCHER, send: process.send, connected: process.connected };
afterEach(() => {
  for (const [k, v] of [['MERA_NEWS_APP_HOME', saved.home], ['MERA_NEWS_LAUNCHER', saved.launcher]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  process.send = saved.send;
  (process as { connected: boolean }).connected = saved.connected;
});
/** Pretends this process is run by the launcher; returns what it was sent. */
function supervise(app: string) {
  const sent: unknown[] = [];
  process.env.MERA_NEWS_APP_HOME = app;
  process.env.MERA_NEWS_LAUNCHER = '1';
  process.send = ((m: unknown) => (sent.push(m), true)) as typeof process.send;
  (process as { connected: boolean }).connected = true;
  return sent;
}

const file = (dataDir: string) => path.join(dataDir, 'first-run.json');
const withCounts = (facts: number, ai: unknown = null) => async () => ({ ...STATUS, counts: { ...STATUS.counts, facts }, ai });

test('with no file, a pod with facts or an AI service is done and a new one starts at the source', async () => {
  for (const [status, step] of [[withCounts(2), 'done'], [withCounts(0, { model: 'm' }), 'done'], [withCounts(0), 'source']] as const) {
    const { r, get } = await signedIn({}, undefined, status);
    try {
      assert.equal((await get('/api/status/')).body.firstRun.step, step);
    } finally {
      await r.stop();
    }
  }
});

test('a step is saved privately, shows in status, and a bad step is refused', async () => {
  const { r, get, post } = await signedIn({}, undefined, withCounts(0));
  try {
    assert.equal((await post('/api/first-run/', { step: 'nope' })).status, 400);
    assert.equal(fs.existsSync(file(r.dataDir)), false);
    assert.deepEqual((await post('/api/first-run/', { step: 'ai' })).body, { step: 'ai' });
    assert.equal((await get('/api/status/')).body.firstRun.step, 'ai');
    if (process.platform !== 'win32') assert.equal(fs.statSync(file(r.dataDir)).mode & 0o777, 0o600);
  } finally {
    await r.stop();
  }
});

test('with an agent connected, the AI and profile steps are left out until there is an AI service', async () => {
  const mark = (d: string) => fs.writeFileSync(path.join(d, 'agent-picks'), '');
  const { r, get, post } = await signedIn({}, mark, withCounts(0));
  try {
    assert.deepEqual((await get('/api/status/')).body.firstRun, { step: 'source', agent: true });
    for (const [step, shown] of [['starters', 'starters'], ['ai', 'login'], ['profile', 'login'], ['login', 'login'], ['done', 'done']]) {
      await post('/api/first-run/', { step });
      assert.deepEqual((await get('/api/status/')).body.firstRun, { step: shown, agent: true }, step);
    }
  } finally {
    await r.stop();
  }
  const own = await signedIn({}, (d) => (mark(d), fs.writeFileSync(file(d), '{"step":"profile"}')), withCounts(0, { model: 'm' }));
  try {
    assert.deepEqual((await own.get('/api/status/')).body.firstRun, { step: 'profile' });
  } finally {
    await own.r.stop();
  }
});

test('an unreadable file falls back to the migration', async () => {
  const { r, get } = await signedIn({}, (d) => fs.writeFileSync(file(d), '{nope'), withCounts(0));
  try {
    assert.equal((await get('/api/status/')).body.firstRun.step, 'source');
  } finally {
    await r.stop();
  }
});

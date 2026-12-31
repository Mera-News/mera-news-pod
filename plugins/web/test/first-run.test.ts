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
  const auth = { 'x-mera-site': '2', authorization: `Bearer ${session}` };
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
const setupAt = (done: boolean, asked: unknown[] = []) => ({ state: async (o: unknown) => (asked.push(o), { done, step: done ? 'ending' : 'trust' }) }) as unknown as PodServices['setup'];
const open = (before?: (dataDir: string) => void, status = withCounts(0), done = false) => signedIn({ setup: setupAt(done) }, before, status);
const saved_ = (step: string) => (d: string) => fs.writeFileSync(file(d), JSON.stringify({ step }));
const mark = (d: string) => fs.writeFileSync(path.join(d, 'agent-picks'), '');

test('with no file, a pod with facts or an AI service is done and a new one starts at the welcome', async () => {
  for (const [status, step] of [[withCounts(2), 'done'], [withCounts(0, { model: 'm' }), 'done'], [withCounts(0), 'welcome']] as const) {
    const { r, get } = await open(undefined, status);
    try {
      assert.equal((await get('/api/status/')).body.firstRun.step, step);
    } finally {
      await r.stop();
    }
  }
});

test('a step is saved privately, shows in status with where setup is, and a bad step is refused', async () => {
  const { r, get, post } = await open();
  try {
    for (const step of ['nope', 'profile']) assert.equal((await post('/api/first-run/', { step })).status, 400, step);
    assert.equal(fs.existsSync(file(r.dataDir)), false);
    assert.deepEqual((await post('/api/first-run/', { step: 'setup' })).body, { step: 'setup' });
    assert.deepEqual((await get('/api/status/')).body.firstRun, { step: 'setup', setup: { done: false, step: 'trust' } });
    if (process.platform !== 'win32') assert.equal(fs.statSync(file(r.dataDir)).mode & 0o777, 0o600);
  } finally {
    await r.stop();
  }
});

test('an older profile step reads as setup, and setup that has ended is done', async () => {
  for (const [done, step] of [[false, 'setup'], [true, 'done']] as const) {
    const { r, get } = await open(saved_('profile'), withCounts(0), done);
    try {
      assert.equal((await get('/api/status/')).body.firstRun.step, step);
    } finally {
      await r.stop();
    }
  }
});

test('with an AI app connected, the AI step alone is left out, until there is an AI service', async () => {
  const asked: unknown[] = [];
  const { r, get, post } = await signedIn({ setup: setupAt(false, asked) }, mark, withCounts(0));
  try {
    for (const [step, shown] of [['source', 'source'], ['ai', 'login'], ['setup', 'setup'], ['done', 'done']]) {
      await post('/api/first-run/', { step });
      const body = (await get('/api/status/')).body;
      assert.deepEqual([body.firstRun.step, body.agent], [shown, true], step);
    }
    assert.deepEqual(asked[0], { agent: true });
  } finally {
    await r.stop();
  }
  const own = await open((d) => (mark(d), saved_('ai')(d)), withCounts(0, { model: 'm' }));
  try {
    assert.equal((await own.get('/api/status/')).body.firstRun.step, 'ai');
  } finally {
    await own.r.stop();
  }
});

test('an unreadable file falls back to the migration', async () => {
  const { r, get } = await open((d) => fs.writeFileSync(file(d), '{nope'));
  try {
    assert.equal((await get('/api/status/')).body.firstRun.step, 'welcome');
  } finally {
    await r.stop();
  }
});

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

const update = (cur: string, latest: string | null, failed: string | null = null) => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'update.json'), JSON.stringify({ current: cur, latest, failed, checkedAt: 1 }));
  return d;
};

test('the update state shows versions and never a process id', async () => {
  supervise(update('1.0.0', '1.1.0', '1.0.9'));
  const { r, get } = await signedIn({});
  try {
    const res = await get('/api/update/');
    assert.deepEqual(res.body, { supervised: true, version: '1.0.0', latest: '1.1.0', failed: '1.0.9' });
    assert.ok(!/pid/i.test(res.raw));
  } finally {
    await r.stop();
  }
});

test('update and remove reach the launcher only when it runs this pod', async () => {
  const { r, post } = await signedIn({});
  try {
    delete process.env.MERA_NEWS_LAUNCHER;
    process.env.MERA_NEWS_APP_HOME = update('1.0.0', '1.1.0');
    assert.equal((await post('/api/update/')).body.error, 'not_supervised');
    assert.equal((await post('/api/remove/', { deleteData: false })).body.error, 'not_supervised');
    const sent = supervise(update('1.0.0', '1.1.0'));
    assert.deepEqual((await post('/api/update/')).body, { updating: true });
    assert.deepEqual((await post('/api/remove/', { deleteData: true })).body, { removing: true });
    assert.deepEqual(sent, [{ meraNews: 'update' }, { meraNews: 'uninstall', deleteData: true }]);
  } finally {
    await r.stop();
  }
});

test('remove needs deleteData as a boolean', async () => {
  const sent = supervise(tmp());
  const { r, post } = await signedIn({});
  try {
    for (const body of [{}, { deleteData: 'yes' }, { deleteData: 1 }]) assert.equal((await post('/api/remove/', body)).body.error, 'bad_input');
    assert.deepEqual(sent, []);
  } finally {
    await r.stop();
  }
});

test('an update with nothing newer says up_to_date and asks nothing', async () => {
  for (const d of [update('1.0.0', '1.0.0'), update('1.0.0', null), tmp()]) {
    const sent = supervise(d);
    const { r, post } = await signedIn({});
    try {
      assert.equal((await post('/api/update/')).body.error, 'up_to_date');
      assert.deepEqual(sent, []);
    } finally {
      await r.stop();
    }
  }
});

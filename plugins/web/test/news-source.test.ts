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

const KEY = 'k'.repeat(20);

/** An installed app folder: `server` says the news server is there, to download, or not made for this computer. */
function app(server: 'downloaded' | 'missing' | 'unsupported', port = 4321) {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'launcher.json'), JSON.stringify({ storePort: port }));
  fs.mkdirSync(path.join(d, 'current'));
  if (server === 'unsupported') return d;
  fs.writeFileSync(path.join(d, 'current', 'news-server.json'), JSON.stringify({ id: 'abc', bytes: 1, unpackedBytes: 2, modelBytes: 3 }));
  if (server === 'downloaded') {
    fs.mkdirSync(path.join(d, 'news-server', 'abc', 'local', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(d, 'news-server', 'abc', 'local', 'dist', 'cli.mjs'), '');
  }
  return d;
}

test('a Mera News key is saved through the pod, never echoed or logged, and the launcher is asked to restart', async () => {
  const sent = supervise(app('missing'));
  const set: unknown[] = [];
  const { r, post } = await signedIn({ newsSource: { get: async () => ({ kind: 'mera', url: 'https://api.mera.news', keySaved: true }), set: async (c: unknown) => (set.push(c), { set: true as const }) } as PodServices['newsSource'] });
  try {
    const res = await post('/api/news-source/', { kind: 'mera', apiKey: ` ${KEY} ` });
    assert.deepEqual(res.body, { set: true, restart: 'now' });
    assert.deepEqual(set, [{ kind: 'mera', apiKey: KEY }]);
    assert.deepEqual(sent, [{ meraNews: 'restart' }]);
    assert.ok(!res.raw.includes(KEY));
    assert.ok(!r.logs.join('\n').includes(KEY));
  } finally {
    await r.stop();
  }
});

test('restart is manual when the pod is not run by the launcher', async () => {
  delete process.env.MERA_NEWS_LAUNCHER;
  const { r, post } = await signedIn({ newsSource: { set: async () => ({ set: true as const }) } as unknown as PodServices['newsSource'] });
  try {
    assert.deepEqual((await post('/api/news-source/', { kind: 'mera', apiKey: KEY })).body, { set: true, restart: 'manual' });
  } finally {
    await r.stop();
  }
});

test('a key outside 16 to 200 characters is refused before the pod is asked', async () => {
  let asked = 0;
  const { r, post } = await signedIn({ newsSource: { set: async () => (asked++, { set: true as const }) } as unknown as PodServices['newsSource'] });
  try {
    for (const apiKey of ['k'.repeat(15), 'k'.repeat(201), '', 7]) {
      const res = await post('/api/news-source/', { kind: 'mera', apiKey });
      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'bad_input');
    }
    assert.equal(asked, 0);
  } finally {
    await r.stop();
  }
});

test('own sources need the launcher and a downloaded news server', async () => {
  const set: unknown[] = [];
  const services = { newsSource: { get: async () => ({ kind: 'mera', url: 'u', keySaved: false }), set: async (c: unknown) => (set.push(c), { set: true as const }) } as PodServices['newsSource'] };
  const { r, post, get } = await signedIn(services);
  try {
    delete process.env.MERA_NEWS_LAUNCHER;
    const refused = await post('/api/news-source/', { kind: 'own' });
    assert.equal(refused.status, 400);
    assert.equal(refused.body.error, 'no_launcher');
    assert.deepEqual(set, []);
    const sent = supervise(app('missing'));
    assert.deepEqual((await get('/api/news-source/')).body, { kind: 'mera', url: 'u', keySaved: false, supervised: true, ownSources: false });
    const sent2 = supervise(app('downloaded', 5555));
    assert.deepEqual((await post('/api/news-source/', { kind: 'own' })).body, { set: true, restart: 'now' });
    assert.deepEqual(set, [{ kind: 'own', url: 'http://127.0.0.1:5555' }]);
    assert.deepEqual([sent, sent2], [[], [{ meraNews: 'restart' }]]);
  } finally {
    await r.stop();
  }
});

/** Asks for own sources on an app folder and returns the refusal, after checking nothing was saved, sent or started. */
async function refusedOwn(folder: string) {
  const sent = supervise(folder);
  const set: unknown[] = [];
  const { r, post } = await signedIn({ newsSource: { set: async (c: unknown) => (set.push(c), { set: true as const }) } as unknown as PodServices['newsSource'] });
  try {
    const res = await post('/api/news-source/', { kind: 'own' });
    assert.equal(res.status, 400);
    assert.deepEqual([set, sent, fs.existsSync(path.join(folder, 'news-server'))], [[], [], false]);
    return res.body;
  } finally {
    await r.stop();
  }
}

test('own sources without the news server answer news_server_missing, save nothing and start no download', async () => {
  assert.deepEqual(await refusedOwn(app('missing')), { error: 'news_server_missing', message: 'The news server is not on this computer.', next: 'Download it first, then choose your own sources.' });
});

test('on a computer without a news server the choice says so', async () => {
  assert.deepEqual(await refusedOwn(app('unsupported')), {
    error: 'news_server_unsupported',
    message: 'The news server does not run on this computer.',
    next: "Use Mera News's news server, or a news server on another computer.",
  });
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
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

// Never the real install.
process.env.MERA_NEWS_APP_HOME = tmp();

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
    for (const route of ['/api/remove/', '/api/news-server/remove/']) {
      for (const body of [{}, { deleteData: 'yes' }, { deleteData: 1 }]) assert.equal((await post(route, body)).body.error, 'bad_input');
    }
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

const VIEW = { state: 'downloading', error: null, doneBytes: 5, bytes: 10, running: 'off', update: null };

/** An app folder whose run.json names a fake launcher control server; `seen` is what it was asked. */
async function launcher(t: { after: (fn: () => void) => void }, status = 200, body: object = VIEW) {
  const seen: string[] = [];
  const server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => void server.close());
  const d = tmp();
  fs.writeFileSync(path.join(d, 'run.json'), JSON.stringify({ pid: process.pid, version: '1', controlPort: (server.address() as AddressInfo).port, token: 't', storePid: null }));
  return { d, seen };
}

const ACTIONS = [
  ['/api/news-server/download/', {}],
  ['/api/news-server/cancel/', {}],
  ['/api/news-server/remove/', { deleteData: false }],
  ['/api/news-server/remove/', { deleteData: true }],
  ['/api/news-server/settings/', { everyMinutes: 30 }],
  ['/api/news-server/settings/', { everyMinutes: null }],
  ['/api/news-server/restart/', {}],
  ['/api/news-server/delete-old/', { days: 90 }],
] as const;

test('the news server state comes from the launcher as it is', async (t) => {
  const { d, seen } = await launcher(t);
  supervise(d);
  const { r, get } = await signedIn({});
  t.after(() => r.stop());
  assert.deepEqual((await get('/api/news-server/')).body, { supervised: true, ...VIEW });
  assert.deepEqual(seen, ['GET /news-server']);
});

test('an update under way, or why it failed, comes from the launcher, and the last answer stands once it is gone', async (t) => {
  const running = { updating: { version: '1.1.0', doneBytes: 5, bytes: 10 }, error: null };
  const { d, seen } = await launcher(t, 200, running);
  supervise(d);
  fs.writeFileSync(path.join(d, 'update.json'), JSON.stringify({ current: '1.0.0', latest: '1.1.0', failed: null, checkedAt: 1 }));
  const { r, get } = await signedIn({});
  t.after(() => r.stop());
  const full = { supervised: true, version: '1.0.0', latest: '1.1.0', failed: null, ...running };
  assert.deepEqual((await get('/api/update/')).body, full);
  assert.deepEqual(seen, ['GET /update']);
  // The launcher closes its control server before it stops this pod.
  fs.rmSync(path.join(d, 'run.json'));
  assert.deepEqual((await get('/api/update/')).body, full);
});

test('every change of the news server reaches the launcher', async (t) => {
  const { d, seen } = await launcher(t);
  supervise(d);
  const { r, post } = await signedIn({});
  t.after(() => r.stop());
  for (const [route, body] of ACTIONS) assert.deepEqual((await post(route, body)).body, VIEW);
  assert.deepEqual(seen, ['POST /news-server/download', 'POST /news-server/cancel', 'POST /news-server/remove?deleteData=0', 'POST /news-server/remove?deleteData=1', 'POST /news-server/settings?everyMinutes=30', 'POST /news-server/settings?everyMinutes=0', 'POST /news-server/restart', 'POST /news-server/delete-old?days=90']);
});

test('an interval outside 30 to 1440 minutes and other days are refused before the launcher is asked', async (t) => {
  const { d, seen } = await launcher(t);
  supervise(d);
  const { r, post } = await signedIn({});
  t.after(() => r.stop());
  for (const body of [{}, { everyMinutes: 29 }, { everyMinutes: 1441 }, { everyMinutes: 30.5 }, { everyMinutes: '60' }]) assert.equal((await post('/api/news-server/settings/', body)).body.error, 'bad_input');
  for (const body of [{}, { days: 1 }, { days: '30' }]) assert.equal((await post('/api/news-server/delete-old/', body)).body.error, 'bad_input');
  assert.deepEqual(seen, []);
});

test('a refusal reaches the page with its code and sentence', async (t) => {
  const refusal = { code: 'news_server_updating', message: 'Mera News is updating.', next: 'Try again when the update is finished.' };
  const { d } = await launcher(t, 409, refusal);
  supervise(d);
  const { r, post } = await signedIn({});
  t.after(() => r.stop());
  const res = await post('/api/news-server/download/');
  assert.equal(res.status, 400);
  assert.deepEqual(res.body, { error: refusal.code, message: refusal.message, next: refusal.next });
});

test('without the launcher the state says so and the actions are refused', async (t) => {
  const { d, seen } = await launcher(t);
  delete process.env.MERA_NEWS_LAUNCHER;
  process.env.MERA_NEWS_APP_HOME = d;
  const { r, get, post } = await signedIn({});
  t.after(() => r.stop());
  assert.deepEqual((await get('/api/news-server/')).body, { supervised: false });
  for (const [route, body] of ACTIONS) assert.equal((await post(route, body)).body.error, 'not_supervised');
  assert.deepEqual(seen, []);
});

test('a launcher that does not answer gives launcher_unreachable', async (t) => {
  // No run.json at all, and then a launcher that fails without a sentence of its own.
  for (const d of [tmp(), (await launcher(t, 500, {})).d]) {
    supervise(d);
    const { r, get, post } = await signedIn({});
    t.after(() => r.stop());
    for (const res of [await get('/api/news-server/'), ...(await Promise.all(ACTIONS.map(([route, body]) => post(route, body))))]) {
      assert.equal(res.status, 400);
      assert.deepEqual(res.body, { error: 'launcher_unreachable', message: 'Mera News could not do that now.', next: 'Restart Mera News and try again.' });
    }
  }
});

test('a forwarded request is refused', async (t) => {
  const { d, seen } = await launcher(t);
  supervise(d);
  const { r } = await signedIn({});
  t.after(() => r.stop());
  for (const [route, method] of [['/api/news-server/', 'GET'], ['/api/news-server/download/', 'POST']]) {
    const res = await r.request({ path: route, method, headers: { origin: r.origin(), 'content-type': 'application/json', 'x-forwarded-for': '10.0.0.1' }, body: method === 'POST' ? '{}' : undefined });
    assert.equal(res.status, 403);
  }
  assert.deepEqual(seen, []);
});

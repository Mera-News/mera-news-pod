import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { siteLink } from '../src/link';
import { run, STATUS } from './helpers';

const appHome = fs.mkdtempSync(path.join(os.tmpdir(), 'web-sources-home-'));
process.env.MERA_NEWS_APP_HOME = appHome;
delete process.env.MERA_NEWS_LAUNCHER;
/** Makes the port of `host` the one the launcher runs its news server on. */
const launcherRuns = (host: string, home = appHome) => fs.writeFileSync(path.join(home, 'launcher.json'), JSON.stringify({ storePort: Number(host.split(':')[1]) }));

type Seen = { operationName: string; variables: any; headers: http.IncomingHttpHeaders };

/** A loopback store: answers by operation name, records what it was sent. */
async function fakeStore(answers: Record<string, (v: any) => unknown>) {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const b = JSON.parse(raw);
      seen.push({ operationName: b.operationName, variables: b.variables, headers: req.headers });
      const a = answers[b.operationName];
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(a ? a(b.variables) : { errors: [{ message: 'no' }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  launcherRuns(host);
  return { seen, host, close: () => new Promise<void>((r) => server.close(() => r())) };
}

async function signedIn(host: string) {
  const r = await run({ status: async () => ({ ...STATUS, dataServer: { host } }) });
  const code = /#c=(.+)$/.exec(siteLink(r.dataDir))![1];
  const { session } = JSON.parse((await r.session(code)).body);
  const auth = { authorization: `Bearer ${session}` };
  const get = async (path: string) => {
    const res = await r.request({ path, headers: auth });
    return { status: res.status, body: JSON.parse(res.body || 'null') };
  };
  const post = async (path: string, body: unknown) => {
    const res = await r.request({ path, method: 'POST', headers: { ...auth, origin: r.origin(), 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: JSON.parse(res.body || 'null') };
  };
  return { r, get, post };
}

const feed = { id: 'f1', url: 'https://a.example/feed', name: 'A', publisherId: 'p', status: 'ok', articles: 3 };
const ingest = { IngestNow: () => ({ data: { ingestNow: { queued: true, running: false } } }) };

test('every sources route refuses unless the news comes from the store on this computer', async () => {
  const { r, get, post } = await signedIn('api.mera.news');
  try {
    for (const res of [await get('/api/sources/'), await post('/api/sources/add/', { address: 'a.example' }), await post('/api/sources/change/', { list: 'x' }), await post('/api/sources/fetch/', {})]) {
      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'not_own_sources');
      assert.equal(res.body.message, 'Your news comes from Mera News.');
    }
    // A look-alike host is not loopback.
    const other = await signedIn('127.0.0.1.evil.example:80');
    assert.equal((await other.get('/api/sources/')).body.error, 'not_own_sources');
    await other.r.stop();
    // Another port of this computer is someone's own news server, not the launcher's.
    launcherRuns('127.0.0.1:8788');
    const mine = await signedIn('127.0.0.1:3002');
    assert.equal((await mine.get('/api/sources/')).body.error, 'not_own_sources');
    await mine.r.stop();
  } finally {
    await r.stop();
  }
});

test('reads and writes go to the store with content-type only, and each add fetches now', async () => {
  const store = await fakeStore({
    ...ingest,
    LocalFeeds: () => ({ data: { feeds: [feed] } }),
    LocalStatus: () => ({ data: { localStatus: { articles: 3, fetching: false } } }),
    AddFeed: (v) => ({ data: { addFeed: { ...feed, url: v.address } } }),
  });
  const { r, get, post } = await signedIn(store.host);
  try {
    assert.deepEqual((await get('/api/sources/')).body, { feeds: [feed], status: { articles: 3, fetching: false } });
    assert.equal((await post('/api/sources/add/', { address: 'a.example' })).body.feed.url, 'a.example');
    assert.deepEqual(store.seen.slice(-2).map((s) => s.operationName), ['AddFeed', 'IngestNow']);
    assert.ok(fs.existsSync(path.join(r.dataDir, 'publications-added')));
    assert.deepEqual((await post('/api/sources/fetch/', {})).body, { queued: true, running: false });
    for (const s of store.seen) {
      assert.equal(s.headers.origin, undefined, 'no Origin header');
      assert.equal(s.headers['content-type'], 'application/json');
    }
    // The two routes the publication list replaced.
    assert.equal((await get('/api/sources/starters/')).status, 404);
    assert.equal((await post('/api/sources/remove/', { url: 'u' })).status, 404);
  } finally {
    await r.stop();
    await store.close();
  }
});

/** A launcher that runs this pod, its installed version holding a publication list. */
function installed(t: { after: (fn: () => unknown) => void }, list: unknown, host?: string, everyMinutes: number | null = 30) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'web-sources-app-'));
  fs.mkdirSync(path.join(home, 'current'));
  if (list) fs.writeFileSync(path.join(home, 'current', 'publications.json'), JSON.stringify(list));
  if (host) launcherRuns(host, home);
  const server = http.createServer((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ state: 'downloaded', inUse: true, everyMinutes })));
  const saved = { send: process.send };
  t.after(() => {
    process.env.MERA_NEWS_APP_HOME = appHome;
    delete process.env.MERA_NEWS_LAUNCHER;
    process.send = saved.send;
    return void server.close();
  });
  process.env.MERA_NEWS_APP_HOME = home;
  process.env.MERA_NEWS_LAUNCHER = '1';
  process.send = (() => true) as typeof process.send;
  return new Promise<void>((done) =>
    server.listen(0, '127.0.0.1', () => {
      fs.writeFileSync(path.join(home, 'run.json'), JSON.stringify({ pid: process.pid, version: '1', controlPort: (server.address() as AddressInfo).port, token: 't', storePid: null }));
      done();
    }),
  );
}

const LIST = { id: 'abc', rows: Array.from({ length: 600 }, (_, i) => [`Paper ${i}`, 'NLD', 'nl', `https://p${i}.example/rss`, `p${i}.example`]) };

test('the publication list is the installed version\'s, and empty where there is none', async (t) => {
  await installed(t, LIST);
  const { r, get } = await signedIn('api.mera.news');
  t.after(() => r.stop());
  assert.deepEqual((await get('/api/sources/list/')).body, LIST);
  fs.rmSync(path.join(process.env.MERA_NEWS_APP_HOME!, 'current', 'publications.json'));
  assert.deepEqual((await get('/api/sources/list/')).body, { id: null, rows: [] });
  delete process.env.MERA_NEWS_LAUNCHER;
  assert.deepEqual((await get('/api/sources/list/')).body, { id: null, rows: [] });
});

test('a change adds rows by their exact address and removes in one request, fetching nothing', async (t) => {
  const store = await fakeStore({
    LoadFeeds: (v) => ({ data: { loadFeeds: { loaded: v.only.length, created: v.only.length, updated: 0 } } }),
    RemoveFeeds: () => ({ data: { r0: true, r1: false } }),
  });
  t.after(() => store.close());
  await installed(t, LIST, store.host);
  const { r, post } = await signedIn(store.host);
  t.after(() => r.stop());
  const changed = path.join(r.dataDir, 'publications-added');
  assert.deepEqual((await post('/api/sources/change/', { list: 'abc', remove: ['https://a.example/x', 'https://b.example/y'] })).body, { added: 0, removed: 1 });
  assert.ok(!fs.existsSync(changed), 'nothing was added');
  assert.deepEqual(store.seen[0].variables, { u0: 'https://a.example/x', u1: 'https://b.example/y' });
  assert.deepEqual((await post('/api/sources/change/', { list: 'abc', add: [0, 599] })).body, { added: 2, removed: 0 });
  assert.deepEqual(store.seen[1].variables, { only: ['https://p0.example/rss', 'https://p599.example/rss'] });
  assert.ok(fs.existsSync(changed));
  // Together, the adding goes first: refused, it must leave every publication there.
  assert.deepEqual((await post('/api/sources/change/', { list: 'abc', add: [0], remove: ['https://a.example/x', 'https://b.example/y'] })).body, { added: 1, removed: 1 });
  assert.deepEqual(store.seen.map((s) => s.operationName), ['RemoveFeeds', 'LoadFeeds', 'LoadFeeds', 'RemoveFeeds']);

  assert.equal((await post('/api/sources/change/', { list: 'old', add: [0] })).body.error, 'list_changed');
  for (const body of [{ add: [600] }, { add: [-1] }, { add: [1.5] }, { add: ['0'] }, { add: Array.from({ length: 501 }, (_, i) => i) }, { remove: [''] }, { remove: [5] }, { remove: Array.from({ length: 201 }, () => 'https://a.example') }, { add: 'all' }]) {
    assert.equal((await post('/api/sources/change/', { list: 'abc', ...body })).body.error, 'bad_input', JSON.stringify(body).slice(0, 60));
  }
  assert.equal(store.seen.length, 4);
});

test('a first fetch is left out while the model loads, not after it failed or when only asked', async (t) => {
  let state = 'loading';
  const store = await fakeStore({
    ...ingest,
    LocalModel: () => ({ data: { localStatus: { model: { state } } } }),
    AddFeed: () => ({ data: { addFeed: feed } }),
  });
  t.after(() => store.close());
  await installed(t, LIST, store.host);
  const { r, post } = await signedIn(store.host);
  t.after(() => r.stop());
  const fetched = () => store.seen.filter((s) => s.operationName === 'IngestNow').length;
  for (state of ['loading', 'downloading']) {
    assert.deepEqual((await post('/api/sources/fetch/', { first: true })).body, { queued: true, running: false });
    await post('/api/sources/add/', { address: 'a.example', first: true });
  }
  assert.equal(fetched(), 0);
  for (state of ['failed', 'ready']) await post('/api/sources/fetch/', { first: true });
  assert.equal(fetched(), 2);
  state = 'loading';
  await post('/api/sources/fetch/', {});
  assert.equal(fetched(), 3, 'Fetch now always fetches');
  await installed(t, LIST, store.host, null);
  await post('/api/sources/fetch/', { first: true });
  assert.equal(fetched(), 4, 'only when asked: no fetch is waiting');
});

test('each route refuses the wrong method and a bad body before the store is asked', async () => {
  const store = await fakeStore(ingest);
  const { r, get, post } = await signedIn(store.host);
  try {
    assert.equal((await post('/api/sources/', {})).status, 405);
    assert.equal((await get('/api/sources/add/')).status, 405);
    assert.equal((await get('/api/sources/change/')).status, 405);
    assert.equal((await get('/api/sources/fetch/')).status, 405);
    assert.equal((await post('/api/sources/add/', { address: '' })).body.error, 'bad_input');
    assert.equal((await post('/api/sources/add/', { address: 'x'.repeat(501) })).body.error, 'bad_input');
    assert.equal((await post('/api/sources/add/', { address: 5 })).body.error, 'bad_input');
    assert.equal(store.seen.length, 0);
  } finally {
    await r.stop();
    await store.close();
  }
});

test('store errors pass through with a lower-cased code and the store\'s message; a dead store says so', async () => {
  const store = await fakeStore({ AddFeed: () => ({ errors: [{ message: 'That address is not a feed.', extensions: { code: 'FEED_NOT_FOUND' } }] }) });
  const { r, post } = await signedIn(store.host);
  try {
    const res = await post('/api/sources/add/', { address: 'a.example' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'feed_not_found');
    assert.equal(res.body.message, 'That address is not a feed.');
    assert.deepEqual(store.seen.map((s) => s.operationName), ['AddFeed'], 'no fetch after a failed add');
    await store.close();
    assert.equal((await post('/api/sources/fetch/', {})).body.error, 'store_unreachable');
  } finally {
    await r.stop();
  }
});

test('without the news server on this computer the sources say so', async (t) => {
  const gone = await fakeStore({});
  await gone.close();
  let view = { state: 'not_downloaded', inUse: true };
  const launcher = http.createServer((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(view)));
  await new Promise<void>((r) => launcher.listen(0, '127.0.0.1', r));
  t.after(() => void launcher.close());
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'web-sources-'));
  fs.writeFileSync(path.join(app, 'run.json'), JSON.stringify({ pid: process.pid, version: '1', controlPort: (launcher.address() as AddressInfo).port, token: 't', storePid: null }));
  launcherRuns(gone.host, app);
  launcherRuns(gone.host);
  const saved = { home: process.env.MERA_NEWS_APP_HOME, launcher: process.env.MERA_NEWS_LAUNCHER, send: process.send };
  const { r, get, post } = await signedIn(gone.host);
  const answer = async () => (await get('/api/sources/')).body;
  try {
    process.env.MERA_NEWS_APP_HOME = app;
    delete process.env.MERA_NEWS_LAUNCHER;
    assert.equal((await answer()).error, 'store_unreachable', 'not run by the launcher');
    process.env.MERA_NEWS_LAUNCHER = '1';
    process.send = (() => true) as typeof process.send;
    assert.deepEqual(await answer(), { error: 'news_server_coming', message: 'The news server is not on this computer. Your sources and news are kept.', next: 'See its download on the News server page.' });
    assert.equal((await post('/api/sources/fetch/', {})).body.error, 'news_server_coming');
    // There, or an older version's copy that runs in place and is only starting.
    view = { state: 'downloaded', inUse: true };
    assert.equal((await answer()).error, 'store_unreachable');
    // A news server run by hand is not the launcher's.
    view = { state: 'not_downloaded', inUse: false };
    assert.equal((await answer()).error, 'store_unreachable');
  } finally {
    for (const [k, v] of [['MERA_NEWS_APP_HOME', saved.home], ['MERA_NEWS_LAUNCHER', saved.launcher]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    process.send = saved.send;
    await r.stop();
  }
});

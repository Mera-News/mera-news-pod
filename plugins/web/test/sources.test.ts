import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { siteLink } from '../src/link';
import { run, STATUS } from './helpers';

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
    for (const res of [await get('/api/sources/'), await get('/api/sources/starters/'), await post('/api/sources/add/', { address: 'a.example' }), await post('/api/sources/remove/', { url: 'x' }), await post('/api/sources/fetch/', {}), await post('/api/sources/starters/', { only: ['country:NLD'] })]) {
      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'not_own_sources');
      assert.equal(res.body.message, 'Your news comes from Mera News.');
    }
    // A look-alike host is not loopback.
    const other = await signedIn('127.0.0.1.evil.example:80');
    assert.equal((await other.get('/api/sources/')).body.error, 'not_own_sources');
    await other.r.stop();
  } finally {
    await r.stop();
  }
});

test('reads and writes go to the store with content-type only, and each add or load fetches now', async () => {
  const store = await fakeStore({
    ...ingest,
    LocalFeeds: () => ({ data: { feeds: [feed] } }),
    LocalStatus: () => ({ data: { localStatus: { articles: 3, fetching: false } } }),
    StarterSets: () => ({ data: { starterSets: [{ selector: 'country:NLD', kind: 'country', code: 'NLD', publications: 5 }] } }),
    AddFeed: (v) => ({ data: { addFeed: { ...feed, url: v.address } } }),
    RemoveFeed: () => ({ data: { removeFeed: true } }),
    LoadFeeds: () => ({ data: { loadFeeds: { loaded: 5, created: 5, updated: 0 } } }),
  });
  const { r, get, post } = await signedIn(store.host);
  try {
    assert.deepEqual((await get('/api/sources/')).body, { feeds: [feed], status: { articles: 3, fetching: false } });
    assert.equal((await get('/api/sources/starters/')).body.sets[0].selector, 'country:NLD');
    assert.equal((await post('/api/sources/add/', { address: 'a.example' })).body.feed.url, 'a.example');
    assert.deepEqual(store.seen.slice(-2).map((s) => s.operationName), ['AddFeed', 'IngestNow']);
    assert.deepEqual((await post('/api/sources/remove/', { url: 'u' })).body, { removed: true });
    assert.deepEqual((await post('/api/sources/fetch/', {})).body, { queued: true, running: false });
    assert.deepEqual((await post('/api/sources/starters/', { only: ['country:NLD', 'language:pt-BR'] })).body, { loaded: 5, created: 5, updated: 0 });
    assert.deepEqual(store.seen.slice(-2).map((s) => s.operationName), ['LoadFeeds', 'IngestNow']);
    assert.deepEqual(store.seen.at(-2)!.variables, { only: ['country:NLD', 'language:pt-BR'] });
    for (const s of store.seen) {
      assert.equal(s.headers.origin, undefined, 'no Origin header');
      assert.equal(s.headers['content-type'], 'application/json');
    }
  } finally {
    await r.stop();
    await store.close();
  }
});

test('each route refuses the wrong method and a bad body before the store is asked', async () => {
  const store = await fakeStore(ingest);
  const { r, get, post } = await signedIn(store.host);
  try {
    assert.equal((await post('/api/sources/', {})).status, 405);
    assert.equal((await get('/api/sources/add/')).status, 405);
    assert.equal((await get('/api/sources/remove/')).status, 405);
    assert.equal((await get('/api/sources/fetch/')).status, 405);
    assert.equal((await post('/api/sources/add/', { address: '' })).body.error, 'bad_input');
    assert.equal((await post('/api/sources/add/', { address: 'x'.repeat(501) })).body.error, 'bad_input');
    assert.equal((await post('/api/sources/add/', { address: 5 })).body.error, 'bad_input');
    assert.equal((await post('/api/sources/remove/', {})).body.error, 'bad_input');
    for (const only of [[], 'country:NLD', ['all'], ['country:nld'], ['country:NL'], ['language:EN'], ['country:NLD;x'], Array.from({ length: 21 }, () => 'country:NLD')]) {
      assert.equal((await post('/api/sources/starters/', { only })).body.error, 'bad_input', JSON.stringify(only));
    }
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

test('setup is offered only the starter sets it can load, the worldwide one included', async () => {
  const sets = ['country:NLD', 'country:GLOBAL', 'country:THE KOREA HERALD', 'language:nl', 'language:es_es', 'language:en\n'].map((selector) => ({ selector, kind: selector.split(':')[0], code: selector.split(':')[1], publications: 3 }));
  const store = await fakeStore({ ...ingest, StarterSets: () => ({ data: { starterSets: sets } }), LoadFeeds: () => ({ data: { loadFeeds: { loaded: 3, created: 3, updated: 0 } } }) });
  const { r, get, post } = await signedIn(store.host);
  try {
    assert.deepEqual((await get('/api/sources/starters/')).body.sets.map((s: any) => s.selector), ['country:NLD', 'country:GLOBAL', 'language:nl']);
    assert.equal((await post('/api/sources/starters/', { only: ['country:GLOBAL'] })).status, 200);
  } finally {
    await r.stop();
    await store.close();
  }
});

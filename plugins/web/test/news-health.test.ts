import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { PodServices, SourceCheck } from 'mera-news-pod/plugin-api';
import type { NewsServerView } from '../src/app-home';
import { healthOf, type HealthInput } from '../src/news-health';
import type { FeedView, SourcesReply } from '../src/reply-types';
import { signedIn, STATUS } from './helpers';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'web-health-'));
// Never the real install.
process.env.MERA_NEWS_APP_HOME = tmp();
delete process.env.MERA_NEWS_LAUNCHER;

const NOW = Date.parse('2030-05-10T12:00:00.000Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const SERVER: NewsServerView = {
  state: 'downloaded', error: null, doneBytes: 0, bytes: 1, diskBytes: 2, modelBytes: 3, program: '/p', data: '/d', dataBytes: 4, inUse: true, running: 'ready', update: null,
  everyMinutes: 30, startedAt: ago(5 * HOUR + 12 * MIN), doing: null, deleted: null, fault: null,
};
const feed = (over: Partial<FeedView> = {}): FeedView => ({ id: 'f', url: 'https://a.example/rss', name: 'A', publisherId: 'p', countryCode: 'NLD', languageCode: 'nl', status: 'ok', reason: null, lastSuccessAt: ago(12 * MIN), lastFetchAt: ago(12 * MIN), articles: 3, ...over });
const failing = (reason = 'HTTP 404.', over: Partial<FeedView> = {}) => feed({ status: 'failed', reason, ...over });
const sources = (feeds: FeedView[] = [feed()], over: Partial<SourcesReply['status']> = {}): SourcesReply => ({
  feeds,
  status: { articles: 600, lastIngestAt: ago(12 * MIN - 5000), fetching: false, feeds: { total: feeds.length, ok: 0, failed: 0, notFetched: 0 }, ingest: null, model: { id: 'e5', state: 'ready', doneBytes: null, totalBytes: null, message: null }, problems: [], ...over },
});
const counts = (last24: number) => ({ hours: Array.from({ length: 24 }, (_, i) => ({ from: ago((23 - i) * HOUR), count: (24 - i) * 2 })), last24 });
const AI = { host: 'x', model: 'm', relevanceModel: 'm', reasons: true };
const input = (over: Partial<HealthInput> = {}): HealthInput => ({
  now: NOW, kind: 'own', host: '127.0.0.1:8788',
  status: { ai: AI, reading: 'on', everyMinutes: 15, lastRunAt: ago(4 * MIN), nextReadAt: ago(-11 * MIN), readingNow: false, problems: [] },
  server: SERVER, sources: sources(), check: null, newsBytes: 5_000_000, freeBytes: 212e9, counts: counts(500), addedAt: null, ...over,
});
const codes = (over: Partial<HealthInput>) => healthOf(input(over)).problems.map((p) => `${p.code}${p.stops ? '!' : ''}`);
const vars = (over: Partial<HealthInput>, code: string) => healthOf(input(over)).problems.find((p) => p.code === code)?.vars;

test('a server that works has no problem, and its figures', () => {
  const h = healthOf(input());
  assert.deepEqual(h.problems, []);
  assert.deepEqual(h.read, { lastAt: ago(4 * MIN), nextAt: ago(-11 * MIN), now: false, paused: false });
  assert.deepEqual(h.own!.lastFetch, { endedAt: ago(12 * MIN - 5000), seconds: 5 });
  // Every 30 minutes, counted from the end of the last one, also when the server started again since.
  assert.equal(h.own!.nextFetchAt, ago(-18 * MIN - 5000));
  assert.equal(healthOf(input({ server: { ...SERVER, startedAt: ago(MIN) } })).own!.nextFetchAt, ago(-18 * MIN - 5000));
  assert.deepEqual([h.own!.growsPerDay, h.own!.new24h, h.own!.newsBytes, h.own!.freeBytes, h.everyMinutes], [4_000_000, 500, 5_000_000, 212e9, 30]);
  assert.equal(h.own!.day!.length, 24);
  assert.deepEqual([h.own!.day![0].articles, h.own!.day![23].articles], [2, 2]);
  assert.equal(h.check, null);
});

test('a cut fetch has no time, and the next one is not promised after a missed one', () => {
  const cut = healthOf(input({ sources: sources([feed({ lastFetchAt: ago(MIN) })]) }));
  assert.deepEqual(cut.own!.lastFetch, { endedAt: ago(12 * MIN - 5000), seconds: null });
  // Slept: the fetch 12 minutes ago never ran.
  assert.equal(healthOf(input({ sources: sources([feed({ lastFetchAt: ago(3 * HOUR) })], { lastIngestAt: ago(3 * HOUR - 5000) }) })).own!.nextFetchAt, null);
  assert.equal(healthOf(input({ server: { ...SERVER, everyMinutes: null } })).own!.nextFetchAt, null);
  assert.equal(healthOf(input({ sources: sources([feed()], { fetching: true }) })).own!.nextFetchAt, null);
});

test('growth is hidden without news older than a day, and for a day after publications were added', () => {
  assert.equal(healthOf(input({ counts: counts(600) })).own!.growsPerDay, null);
  assert.equal(healthOf(input({ addedAt: NOW - HOUR })).own!.growsPerDay, null);
  assert.equal(healthOf(input({ addedAt: NOW - 2 * DAY })).own!.growsPerDay, 4_000_000);
  assert.equal(healthOf(input({ counts: null })).own!.day, null);
});

test('problems of the news server on this computer', () => {
  assert.deepEqual(codes({ server: { ...SERVER, running: 'failed' }, sources: null }), ['stopped!']);
  assert.deepEqual(codes({ server: { ...SERVER, running: 'waiting', state: 'not_downloaded' }, sources: null }), ['missing!']);
  assert.deepEqual(codes({ server: { ...SERVER, running: 'off', state: 'unsupported' }, sources: null }), ['missing!']);
  assert.deepEqual(codes({ server: { ...SERVER, running: 'waiting', state: 'downloading' }, sources: null }), []);
  // An older version's copy that runs while the program is not here yet.
  assert.deepEqual(codes({ server: { ...SERVER, state: 'not_downloaded' } }), []);
  assert.deepEqual(codes({ sources: sources([feed()], { model: { id: 'e5', state: 'failed', doneBytes: null, totalBytes: null, message: 'cut' } }) }), ['model!']);
  assert.deepEqual(codes({ sources: sources([failing('getaddrinfo ENOTFOUND a.example'), failing('The feed did not answer within 30 seconds.')]) }), ['offline!']);
  assert.deepEqual(codes({ sources: sources([failing('getaddrinfo ENOTFOUND a.example'), failing('HTTP 404.')]) }), ['all_failed!']);
  const old = sources([feed({ lastFetchAt: ago(14 * DAY) })], { lastIngestAt: ago(14 * DAY - 5000) });
  assert.deepEqual(codes({ sources: old }), ['late']);
  assert.deepEqual(vars({ sources: old }, 'late'), { at: ago(14 * DAY - 5000) });
  assert.deepEqual(codes({ sources: old, server: { ...SERVER, everyMinutes: null } }), []);
  assert.deepEqual(codes({ freeBytes: 1.2e9 }), ['disk_low']);
  assert.deepEqual(vars({ freeBytes: 3e9, counts: { ...counts(500), last24: 15_000 }, sources: sources([feed()], { articles: 20_000 }) }, 'disk_grows'), { free: 3e9, perDay: 120_000_000 });
  const slow = sources([feed({ lastFetchAt: ago(53 * MIN) })]);
  assert.deepEqual(vars({ sources: slow }, 'too_long'), { seconds: 41 * 60 + 5, minutes: 30, better: 180 });
  const some = [failing('HTTP 404.', { lastSuccessAt: ago(4 * DAY) }), ...Array.from({ length: 9 }, () => feed())];
  assert.deepEqual(vars({ sources: sources(some) }, 'some_failed'), { failed: 1, days: 3 });
  assert.deepEqual(codes({ sources: sources([failing(), feed()]) }), [], 'failed, but worked today');
  assert.deepEqual(codes({ sources: sources([failing('HTTP 404.', { lastSuccessAt: null }), feed()]) }), ['some_failed']);
  assert.deepEqual(codes({ sources: sources([failing('HTTP 404.', { lastSuccessAt: null }), feed()]), addedAt: NOW - DAY }), [], 'only just added');
  const many = [failing(), failing(), failing(), ...Array.from({ length: 12 }, () => feed())];
  assert.deepEqual(vars({ sources: sources(many) }, 'many_failed'), { failed: 3, total: 15 });
  assert.deepEqual(vars({ server: { ...SERVER, update: { version: '0.6.0', bytes: 9, doneBytes: null } } }, 'update'), { version: '0.6.0', bytes: 9 });
});

const check = (state: SourceCheck['state'], over: Partial<SourceCheck> = {}): SourceCheck => ({ state, at: ago(MIN), lastArticleAt: state === 'ok' ? ago(6 * MIN) : null, articles24h: 1, ...over });
const elsewhere = (kind: 'mera' | 'other', c: SourceCheck | null, status: Partial<HealthInput['status']> = {}): Partial<HealthInput> => ({ kind, server: null, sources: null, counts: null, check: c, status: { ...input().status, ...status } });
const unread = { lastRunAt: ago(3 * DAY), problems: [{ code: 'read_failing', who: 'person' as const, fix: '' }] };

test('problems of a news server elsewhere', () => {
  assert.equal(healthOf(input(elsewhere('mera', check('ok')))).own, null);
  assert.deepEqual(codes(elsewhere('mera', check('ok'))), []);
  assert.deepEqual(codes(elsewhere('mera', null)), []);
  assert.deepEqual(codes(elsewhere('mera', check('key_refused'))), ['key!']);
  assert.deepEqual(codes(elsewhere('mera', null, { problems: [{ code: 'data_key_refused', who: 'person', fix: '' }] })), ['key!']);
  assert.deepEqual(codes(elsewhere('mera', check('limit'))), ['limit!']);
  assert.deepEqual(vars(elsewhere('mera', check('limit')), 'limit'), { at: '2030-05-11T00:00:00.000Z' });
  assert.deepEqual(codes(elsewhere('mera', check('limit', { at: ago(13 * HOUR) }))), [], 'the count started again at midnight');
  for (const state of ['unreachable', 'bad_certificate', 'not_a_news_server'] as const) assert.deepEqual(codes(elsewhere('other', check(state))), ['unreachable!']);
  assert.deepEqual(codes(elsewhere('other', check('getting_ready'))), ['getting_ready!']);
  assert.deepEqual(codes(elsewhere('other', check('too_old'))), ['too_old!']);
  // A read that worked after the check makes what it said old news.
  assert.deepEqual(codes(elsewhere('other', check('unreachable', { at: ago(HOUR) }))), []);
  const sevenHours = check('ok', { lastArticleAt: ago(7 * HOUR) });
  assert.deepEqual(codes(elsewhere('mera', sevenHours)), ['stale']);
  assert.deepEqual(codes(elsewhere('other', sevenHours)), []);
  assert.deepEqual(codes(elsewhere('other', check('ok', { lastArticleAt: ago(3 * DAY) }))), ['stale']);
  // Fresh when it was checked, however long the page has been open.
  assert.deepEqual(codes(elsewhere('mera', check('ok', { at: ago(9 * HOUR), lastArticleAt: ago(9 * HOUR) }))), []);
  assert.deepEqual(codes(elsewhere('mera', null, { lastRunAt: ago(31 * MIN) })), ['not_read']);
  assert.deepEqual(codes(elsewhere('mera', null, { reading: 'paused' })), ['not_read']);
  assert.deepEqual(codes(elsewhere('mera', null, { lastRunAt: null })), [], 'no read has worked yet');
  const noAi = healthOf(input(elsewhere('mera', null, { ai: null, reading: 'paused', ...unread })));
  assert.deepEqual([noAi.problems, noAi.read], [[], null]);
});

/** A planted news server on this computer, without a launcher: what it was asked, and what it answers. */
async function planted(t: { after: (fn: () => Promise<void>) => void }, feeds: FeedView[] = [feed()]) {
  const state = { articles: 600, fetching: false, asked: [] as string[] };
  const store = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const { operationName, query } = JSON.parse(raw) as { operationName: string; query: string };
      state.asked.push(operationName);
      const fields = [...query.matchAll(/(h\d+): recentArticleCount\(since: "([^"]+)"\)/g)];
      const reply =
        operationName === 'LocalFeeds' ? { feeds }
        : operationName === 'LocalStatus' ? { localStatus: sources(feeds, { articles: state.articles, fetching: state.fetching }).status }
        : Object.fromEntries(fields.map(([, name, since]) => [name, Math.floor((Date.now() - Date.parse(since)) / HOUR) + 1]));
      // Slow enough for a second question to arrive before the first is answered.
      setTimeout(() => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: reply })), 50);
    });
  });
  await new Promise<void>((done) => store.listen(0, '127.0.0.1', done));
  const port = (store.address() as AddressInfo).port;
  const host = `127.0.0.1:${port}`;
  const home = tmp();
  fs.writeFileSync(path.join(home, 'launcher.json'), JSON.stringify({ storePort: port }));
  const saved = process.env.MERA_NEWS_APP_HOME;
  process.env.MERA_NEWS_APP_HOME = home;
  const { r, get } = await signedIn({
    services: {
      reading: { status: async () => ({ ...STATUS, dataServer: { host } }) },
      newsSource: { get: async () => ({ kind: 'own', url: `http://${host}` }), check: async () => assert.fail('never checked here') },
    } as unknown as Partial<PodServices>,
  });
  t.after(async () => {
    process.env.MERA_NEWS_APP_HOME = saved;
    await r.stop();
    store.close();
  });
  const times = (name: string) => state.asked.filter((n) => n === name).length;
  return { state, times, health: async () => (await get('/api/news-health/')).body };
}

test('asked again before it answered, the news server is asked once', async (t) => {
  const { times, health } = await planted(t);
  const all = await Promise.all([health(), health(), health()]);
  assert.deepEqual([times('LocalFeeds'), times('LocalStatus'), times('LocalDay')], [1, 1, 1]);
  assert.equal(all[2].own.new24h, 25);
});

test('the hours of the day are counted once in 5 minutes, and new articles still show', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2030-05-10T12:10:00.000Z') });
  const { state, times, health } = await planted(t);
  await health();
  state.articles += 10;
  const h = await health();
  assert.equal(times('LocalDay'), 1);
  assert.deepEqual([h.own.new24h, h.own.day[23].articles, h.own.day[22].articles], [35, 11, 1]);
  // Old news was deleted: the old count says nothing any more.
  state.articles = 500;
  assert.equal((await health()).own.new24h, 25);
  assert.equal(times('LocalDay'), 2);
  t.mock.timers.tick(5 * MIN);
  await health();
  assert.equal(times('LocalDay'), 3);
});

test('a long list of publications is not read every second while it is fetched', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2030-05-10T12:10:00.000Z') });
  const many = Array.from({ length: 241 }, (_, n) => feed({ id: `f${n}` }));
  const long = await planted(t, many);
  long.state.fetching = true;
  await long.health();
  await long.health();
  assert.deepEqual([long.times('LocalFeeds'), long.times('LocalStatus')], [1, 1]);
  t.mock.timers.tick(15_000);
  long.state.fetching = false;
  await long.health();
  // At rest it is asked seldom, so every answer is new.
  await long.health();
  assert.equal(long.times('LocalFeeds'), 3);

  const short = await planted(t);
  short.state.fetching = true;
  await short.health();
  await short.health();
  assert.equal(short.times('LocalFeeds'), 2);
});

test('a server elsewhere is checked by itself only after a read failed, and then at most every 5 minutes', async (t) => {
  let asked = 0;
  let status = { ...STATUS, ai: AI, reading: 'on' as const, lastRunAt: new Date().toISOString(), problems: [] as typeof STATUS.problems };
  const found = (): SourceCheck => ({ state: 'key_refused', at: new Date().toISOString(), lastArticleAt: null, articles24h: null });
  const { r, get, post } = await signedIn({
    services: {
      reading: { status: async () => status },
      newsSource: { get: async () => ({ kind: 'mera', url: 'https://api.mera.news' }), check: async () => (asked++, found()) },
    } as unknown as Partial<PodServices>,
  });
  t.after(() => r.stop());
  const health = async () => (await get('/api/news-health/')).body;
  assert.deepEqual([(await health()).check, asked], [null, 0], 'reads work');
  status = { ...status, problems: [{ code: 'read_failing', who: 'person', fix: '' }] as never };
  assert.equal((await health()).problems[0].code, 'key');
  await health();
  assert.equal(asked, 1);
  assert.equal((await post('/api/news-source/check/', {})).body.state, 'key_refused');
  assert.equal(asked, 2);
  assert.equal((await health()).check.state, 'key_refused');
  assert.equal(asked, 2);
});

test('figures of the news server on this computer come from its planted publications', async (t) => {
  const home = tmp();
  const data = tmp();
  fs.writeFileSync(path.join(data, 'news.db'), 'x'.repeat(1000));
  fs.writeFileSync(path.join(data, 'news.db-wal'), 'x'.repeat(24));
  const feeds = [feed({ lastFetchAt: new Date(Date.now() - 20_000).toISOString() }), failing('HTTP 404.', { id: 'g', lastSuccessAt: null, lastFetchAt: new Date(Date.now() - 19_000).toISOString() })];
  const store = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const { operationName, query } = JSON.parse(raw) as { operationName: string; query: string };
      const fields = [...query.matchAll(/(h\d+): recentArticleCount\(since: "([^"]+)"\)/g)];
      const reply =
        operationName === 'LocalFeeds' ? { feeds }
        : operationName === 'LocalStatus' ? { localStatus: sources(feeds, { lastIngestAt: new Date(Date.now() - 15_000).toISOString() }).status }
        // One article an hour for two days.
        : Object.fromEntries(fields.map(([, name, since]) => [name, Math.floor((Date.now() - Date.parse(since)) / HOUR) + 1]));
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: reply }));
    });
  });
  await new Promise<void>((done) => store.listen(0, '127.0.0.1', done));
  const host = `127.0.0.1:${(store.address() as AddressInfo).port}`;
  const launcher = http.createServer((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...SERVER, data, startedAt: new Date(Date.now() - 60_000).toISOString() })));
  await new Promise<void>((done) => launcher.listen(0, '127.0.0.1', done));
  fs.writeFileSync(path.join(home, 'run.json'), JSON.stringify({ pid: process.pid, version: '1', controlPort: (launcher.address() as AddressInfo).port, token: 't', storePid: null }));
  fs.writeFileSync(path.join(home, 'launcher.json'), JSON.stringify({ storePort: Number(host.split(':')[1]) }));
  const saved = { home: process.env.MERA_NEWS_APP_HOME, send: process.send };
  process.env.MERA_NEWS_APP_HOME = home;
  process.env.MERA_NEWS_LAUNCHER = '1';
  process.send = (() => true) as typeof process.send;
  const { r, get } = await signedIn({
    services: {
      reading: { status: async () => ({ ...STATUS, dataServer: { host } }) },
      newsSource: { get: async () => ({ kind: 'own', url: `http://${host}` }), check: async () => assert.fail('never checked here') },
    } as unknown as Partial<PodServices>,
  });
  t.after(async () => {
    process.env.MERA_NEWS_APP_HOME = saved.home;
    delete process.env.MERA_NEWS_LAUNCHER;
    process.send = saved.send;
    await r.stop();
    store.close();
    launcher.close();
  });

  const h = (await get('/api/news-health/')).body;
  assert.deepEqual([h.kind, h.host, h.everyMinutes, h.problems.map((p: { code: string }) => p.code)], ['own', host, 30, ['some_failed']]);
  assert.equal(h.own.newsBytes, 1024);
  assert.ok(h.own.freeBytes > 0);
  assert.equal(h.own.lastFetch.seconds, 5);
  assert.ok(h.own.nextFetchAt);
  assert.equal(h.own.new24h, 25);
  assert.equal(h.own.day.length, 24);
  assert.equal(h.own.day.filter((d: { articles: number }) => d.articles === 1).length, 24);
  assert.equal(h.own.growsPerDay, 25 * 8000);
  assert.equal(h.read, null);
});

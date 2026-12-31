import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { Child } from '../boot/helpers';
import { call, killAll, ok, startServicesPod, until, world } from './helpers';

after(killAll);

const start = async (home: string) => {
  const pod = startServicesPod(home);
  assert.deepEqual(await pod.first, { ready: true });
  return pod;
};
const readRow = (pod: Child, key: string) => pod.ask('internal', { file: 'prefs', fn: 'readPref', args: [key] });
const writeRow = (pod: Child, key: string, value: string) => pod.ask('internal', { file: 'prefs', fn: 'writePref', args: [key, value] });
const countOf = async (pod: Child, table: string) => (await ok(pod, 'settings.data')).rows.find((r: { key: string }) => r.key === table)?.count;

test('preferences are kept in the app’s own rows and formats', async () => {
  const w = await world();
  try {
    const pod = await start(w.home);
    assert.deepEqual(await ok(pod, 'settings.prefs'), { startupTab: 'feed', autoInsert: true, minimap: false, relatedSort: 'best' });
    const set = await ok(pod, 'settings.setPrefs', { startupTab: 'explore', autoInsert: false, minimap: true, relatedSort: 'oldest' });
    assert.deepEqual(set, { startupTab: 'explore', autoInsert: false, minimap: true, relatedSort: 'oldest' });
    assert.deepEqual(
      [await readRow(pod, 'startup_tab'), await readRow(pod, 'feed_algo'), await readRow(pod, 'feed_minimap'), await readRow(pod, 'related_articles_sort')],
      ['world', '{"autoInsert":false}', 'true', 'oldest'],
    );
    assert.equal((await ok(pod, 'settings.setPrefs', { relatedSort: 'best' })).startupTab, 'explore', 'what is not named stays');
    assert.equal(await readRow(pod, 'related_articles_sort'), 'relevance');
    for (const bad of [{ startupTab: 'you' }, { autoInsert: 'no' }, { relatedSort: 'relevance' }]) assert.equal((await call(pod, 'settings.setPrefs', bad)).error?.code, 'bad_input');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('with nothing to fill the Feed an unchosen opening tab is Explore, and a chosen one stays', async () => {
  const w = await world({ config: { ai: undefined } });
  try {
    const pod = await start(w.home);
    assert.equal((await ok(pod, 'settings.prefs')).startupTab, 'explore');
    assert.equal((await ok(pod, 'settings.prefs', { agent: true })).startupTab, 'feed', 'an AI app fills the Feed');
    assert.equal((await ok(pod, 'settings.setPrefs', { startupTab: 'feed' })).startupTab, 'feed');
    assert.equal((await ok(pod, 'settings.prefs')).startupTab, 'feed');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('notifiers are saved in pod.json, https only, and no reply ever holds an address', async () => {
  const w = await world();
  const config = () => JSON.parse(fs.readFileSync(path.join(w.home, 'pod.json'), 'utf8'));
  try {
    const pod = await start(w.home);
    const off = { on: false, saved: false, host: null };
    assert.deepEqual(await ok(pod, 'settings.notify'), { ntfy: off, webhook: off });
    const before = config();
    for (const change of [{ ntfy: { on: true, url: 'http://ntfy.example/secret-topic' } }, { ntfy: { on: true, url: 'https://me:pw@ntfy.example/t' } }, { webhook: { on: true } }, { ntfy: { on: false, url: 'nope' } }]) {
      assert.equal((await call(pod, 'settings.setNotify', change)).error?.code, 'bad_input', JSON.stringify(change));
    }
    assert.deepEqual(config(), before, 'a refused address saves nothing');

    assert.deepEqual(await ok(pod, 'settings.setNotify', { ntfy: { on: true, url: 'https://ntfy.example/secret-topic' } }), { set: true });
    const view = await ok(pod, 'settings.notify');
    assert.deepEqual(view, { ntfy: { on: true, saved: true, host: 'ntfy.example' }, webhook: off });
    assert.doesNotMatch(JSON.stringify(view), /secret-topic/);
    assert.deepEqual(config(), { ...before, notify: { ntfy: { enabled: true, url: 'https://ntfy.example/secret-topic' } } });
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(w.home, 'pod.json')).mode & 0o777, 0o600);

    await ok(pod, 'settings.setNotify', { ntfy: { on: false } });
    assert.deepEqual((await ok(pod, 'settings.notify')).ntfy, { on: false, saved: true, host: 'ntfy.example' });
    assert.equal(config().notify.ntfy.url, 'https://ntfy.example/secret-topic');
    assert.ok(!pod.logs.some((l) => l.includes('secret-topic')));
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('the data page counts and pages only what a phone is sent, and exports the reading history', async () => {
  const w = await world();
  try {
    const pod = await start(w.home);
    await pod.ask('holdReads', true);
    await until(() => pod.ask('readsRunning'), (running) => running === false, 'the first read to end');
    await pod.ask('plant', Array.from({ length: 60 }, (_, i) => ({ id: `r${String(i).padStart(2, '0')}` })));
    await writeRow(pod, 'onboarding_home_town', 'a private town');
    await writeRow(pod, 'app_language', 'en');

    const data = await ok(pod, 'settings.data');
    assert.ok(data.bytes > 0 && data.freeBytes > 0);
    assert.equal(await countOf(pod, 'article_suggestions'), 60);
    assert.ok(!data.rows.some((r: { key: string }) => ['inference_jobs', 'conversations', 'user_personas'].includes(r.key)));

    const one = await ok(pod, 'settings.table', 'article_suggestions', null);
    assert.equal(one.items.length, 50);
    assert.ok(!('_status' in one.items[0]) && !('_changed' in one.items[0]));
    const two = await ok(pod, 'settings.table', 'article_suggestions', one.cursor);
    assert.deepEqual([two.items.length, two.items[0].id, two.cursor], [10, 'r50', null]);

    const settings = JSON.stringify((await ok(pod, 'settings.table', 'settings', null)).items);
    assert.match(settings, /app_language/);
    assert.doesNotMatch(settings, /private town|onboarding_home_town/);
    for (const key of ['inference_jobs', 'user_personas', 'nope']) assert.equal((await call(pod, 'settings.table', key, null)).error?.code, 'bad_input', key);

    await ok(pod, 'article.visited', 'r00');
    const file = await ok(pod, 'settings.exportHistory', 'The last 30 days.');
    assert.match(file.name, /^mera-news-reading-history-\d{4}-\d{2}-\d{2}\.json$/);
    const out = JSON.parse(file.text);
    assert.deepEqual([out.windowNote, out.totalArticles, out.articles[0].publicationName], ['The last 30 days.', 1, 'Paper r00']);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('each clear takes what it names and no more: the feed, the reading history, the profile with every reason', async () => {
  const w = await world();
  const verdicts = path.join(w.home, 'data', 'verdicts.json');
  fs.mkdirSync(path.dirname(verdicts), { recursive: true });
  fs.writeFileSync(verdicts, JSON.stringify({ stories: {}, shown: { x: Date.now() } }));
  try {
    const pod = await start(w.home);
    await pod.ask('holdReads', true);
    await until(() => pod.ask('readsRunning'), (running) => running === false, 'the first read to end');
    const fact = await pod.ask('plantFact', { statement: 'Follows chess', status: 'done', topics: [{ text: 'chess' }] });
    const plant = () => pod.ask('plant', [{ id: 'a', factIds: [fact.id] }]);
    await plant();
    await ok(pod, 'article.visited', 'a');
    await ok(pod, 'article.opened', 'a', 'feed');

    assert.deepEqual(await ok(pod, 'settings.clear', 'history'), { ok: true });
    assert.deepEqual([await countOf(pod, 'publication_visits'), await countOf(pod, 'story_impressions'), await countOf(pod, 'article_suggestions')], [0, 0, 1]);

    await ok(pod, 'settings.clear', 'feed');
    assert.deepEqual([await countOf(pod, 'article_suggestions'), await countOf(pod, 'facts')], [0, 1]);
    assert.doesNotMatch(fs.readFileSync(verdicts, 'utf8'), /"x"/, 'what was shown is offered again');

    await plant();
    await ok(pod, 'settings.clear', 'profile');
    for (const table of ['facts', 'topics', 'article_suggestions', 'article_suggestion_facts']) assert.equal(await countOf(pod, table), 0, table);
    assert.equal(await pod.ask('rowCount', 'inference_jobs'), 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(verdicts, 'utf8')), { stories: {}, shown: {} });
    assert.equal((await call(pod, 'settings.clear', 'everything')).error?.code, 'bad_input');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a story sent before the feed or the profile is cleared is not sent again when it is read again', async () => {
  const sent: string[] = [];
  const sink = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    sent.push(body);
    res.end('ok');
  });
  await new Promise<void>((resolve) => sink.listen(0, '127.0.0.1', resolve));
  const w = await world({ config: { notify: { webhook: { enabled: true, url: `http://127.0.0.1:${(sink.address() as AddressInfo).port}/hook` } } } });
  try {
    const pod = await start(w.home);
    await pod.ask('holdReads', true);
    await until(() => pod.ask('readsRunning'), (running) => running === false, 'the first read to end');
    await pod.ask('plant', [{ id: 'a' }]);
    await until(async () => sent.length, (n) => n === 1, 'the first send');
    assert.equal((await ok(pod, 'suggestions.get', { limit: 10 })).picks.length, 1);

    for (const what of ['feed', 'profile']) {
      await ok(pod, 'settings.clear', what);
      await ok(pod, 'suggestions.get', { limit: 10, peek: true });
      await pod.ask('plant', [{ id: 'a' }]);
      assert.deepEqual((await ok(pod, 'suggestions.get', { limit: 10 })).picks, [], what);
    }
    // A new story still goes, and it is the only other thing sent.
    await pod.ask('plant', [{ id: 'b' }]);
    await until(async () => sent.length, (n) => n >= 2, 'the send of the new story');
    assert.equal(sent.length, 2);
    assert.match(sent[1], /example\.com\/b/);
    await pod.ask('stop');
  } finally {
    sink.closeAllConnections();
    sink.close();
    await w.close();
  }
});

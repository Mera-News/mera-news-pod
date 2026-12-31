// The state word of the News server screen: one case for each row of the table, and each row winning over the rows under it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newsState, shownProblems, type NewsState } from '../site/lib/news-state';
import type { NewsHealth, NewsServerView, ProblemCode, SourcesReply } from '../src/reply-types';
import { newsScene, type NewsScene } from './fixtures/news';

const of = (scene: NewsScene) => {
  const { get, refused } = newsScene(scene, { ai: true });
  const reply = get['/api/news-server/'];
  return newsState(get['/api/news-health/'], reply.supervised ? reply : null, refused['/api/sources/'] ? null : get['/api/sources/']);
};

test('each scene of the news server has its word', () => {
  const words: Partial<Record<NewsScene, NewsState>> = {
    'own-missing': 'missing', starting: 'starting', 'own-stopped': 'stopped', 'own-empty': 'empty', model: 'preparing',
    'first-fetch': 'fetching', 'own-fetching': 'fetching', 'model-failed': 'noNews', 'own-offline': 'noNews', 'own-late': 'late',
    'own-asked': 'asked', own: 'ok', 'own-problems': 'ok', 'own-update': 'ok', mera: 'ok', other: 'ok',
    'mera-key': 'noNews', 'mera-limit': 'noNews', 'mera-stale': 'stale', 'mera-unread': 'notReading', 'mera-paused': 'notReading',
    'other-unreachable': 'unreachable', 'other-old': 'noNews',
  };
  for (const [scene, word] of Object.entries(words)) assert.equal(of(scene as NewsScene), word, scene);
});

// Everything wrong at once; each step takes the row that won away and the next one has to win.
test('the first row of the table that is true wins', () => {
  const { get } = newsScene('own-fetching', { ai: true });
  const server = { ...newsScene('own', { ai: true }).server, state: 'unsupported', doing: 'deleting', running: 'starting', everyMinutes: null } as NewsServerView;
  const sources: SourcesReply = { ...get['/api/sources/'], feeds: [] };
  sources.status = { ...sources.status, model: { ...sources.status.model, state: 'loading' } };
  const problem = (code: ProblemCode, stops = false) => ({ code, stops, vars: {} });
  const health: NewsHealth = { ...get['/api/news-health/'], problems: [problem('model', true), problem('late'), problem('stale'), problem('not_read')] };
  const is = (word: NewsState) => assert.equal(newsState(health, server, sources), word);
  const without = (code: ProblemCode) => (health.problems = health.problems.filter((p) => p.code !== code));

  is('unsupported');
  server.state = 'downloading';
  is('downloading');
  server.state = 'unpacking';
  is('installing');
  server.state = 'not_downloaded';
  is('older');
  server.running = 'waiting';
  is('missing');
  server.running = 'starting';
  server.state = 'downloaded';
  is('deleting');
  server.doing = 'restarting';
  is('restarting');
  server.doing = null;
  is('starting');
  server.running = 'failed';
  is('stopped');
  server.running = 'ready';
  is('empty');
  sources.feeds = get['/api/sources/'].feeds;
  is('preparing');
  sources.status.model.state = 'ready';
  is('fetching');
  sources.status.fetching = false;
  sources.status.ingest = null;
  is('noNews');
  without('model');
  is('late');
  without('late');
  is('stale');
  without('stale');
  is('notReading');
  without('not_read');
  is('asked');
  server.everyMinutes = 30;
  is('ok');
});

test('the list under the state says the rest, never the same thing twice', () => {
  const p = (code: string, stops = false) => ({ code, stops, vars: {} }) as Parameters<typeof shownProblems>[1][number];
  const codes = (...a: Parameters<typeof shownProblems>) => shownProblems(...a).map((x) => x.code);
  assert.deepEqual(codes('late', [p('late'), p('not_read'), p('disk_low')]), ['not_read', 'disk_low'], 'reading stands still too');
  assert.deepEqual(codes('noNews', [p('key', true), p('stale')]), ['stale']);
  assert.deepEqual(codes('starting', [p('not_read'), p('update')]), ['update'], 'the server is still at work');
});

test('a server elsewhere: unreachable before the rest, checking until it was checked, never a launcher row', () => {
  const { get, server } = newsScene('mera', { ai: true });
  const health = get['/api/news-health/'];
  assert.equal(newsState({ ...health, check: null }, { ...server, state: 'downloading' }, null), 'checking');
  assert.equal(newsState({ ...health, check: null, problems: [{ code: 'key', stops: true, vars: {} }] }, null, null), 'noNews');
  assert.equal(newsState({ ...health, problems: [{ code: 'key', stops: true, vars: {} }, { code: 'unreachable', stops: true, vars: {} }] }, null, null), 'unreachable');
  assert.equal(newsState(newsScene('own', { ai: true }).get['/api/news-health/'], newsScene('own', { ai: true }).server, null), 'checking', 'no answer from the server on this computer is not up to date');
});

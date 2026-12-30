import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barLine, firstWork, isScoring, leavers, panelTexts, pillCount, previewId, seenIds, withLeavers } from '../site/components/feed/lines';
import type { FeedCounts, FeedRow } from '../site/lib/api';

const bar = (line: 'count' | 'updating' | 'ai' | 'news', count = 0, total = 0) => barLine({ bar: { line, count }, total }, null);

test('the bar line for each state', () => {
  assert.deepEqual(bar('count', 12, 30), { text: '12 articles for you', stuck: false, action: null });
  assert.equal(bar('count', 1, 1).text, '1 article for you');
  assert.equal(bar('count', 1200, 1200).text, '1,200 articles for you');
  assert.equal(bar('count').text, 'No articles for you yet');
  assert.equal(bar('count', 0, 4).text, 'Up to date');
  assert.deepEqual(bar('updating'), { text: 'Updating your feed', stuck: false, action: null });
  assert.deepEqual(bar('news'), { text: "Can't reach the news", stuck: true, action: null });
  assert.equal(bar('ai').text, 'Mera could not reach your AI service');
  assert.equal(bar('ai').stuck, true);
});

test('what the news server has to say comes before the pod\'s own line', () => {
  const action = { label: 'Fix', href: '/?page=ai' };
  assert.deepEqual(barLine({ bar: { line: 'count', count: 3 }, total: 3 }, { text: 'Your news server is off', alert: true, action }), {
    text: 'Your news server is off',
    stuck: true,
    action,
  });
});

const counts = (part: Partial<FeedCounts>): FeedCounts => ({ published: 1200, analysed: 300, relevant: 12, read: 2, lastRunAt: '2030-01-01T00:00:00Z', problem: null, ...part });

test('the counts sentence and the message for each state', () => {
  assert.deepEqual(panelTexts(null, false), { message: '', sentence: '' });
  assert.deepEqual(panelTexts(counts({}), false), {
    message: '',
    sentence: "1,200 articles were published in the last 24 hours, 300 were analysed for you, 12 are for you, and you've read 2.",
  });
  assert.match(panelTexts(counts({ relevant: 0 }), true).sentence, /300 were analysed for you, none are for you yet,/);
  assert.deepEqual(panelTexts(counts({ analysed: 0 }), true), { message: '', sentence: '1,200 articles were published in the last 24 hours.' });
  assert.match(panelTexts(counts({ analysed: 0 }), false).message, /published in the last 24 hours, but Mera couldn't analyse/);
  assert.equal(panelTexts(counts({ analysed: 0 }), false).sentence, '');
  assert.match(panelTexts(counts({ relevant: 0 }), false).message, /300 were analysed for you, but none look relevant/);
  assert.match(panelTexts(counts({ published: 0 }), false).message, /couldn't fetch any articles/);
  assert.deepEqual(panelTexts(counts({ published: null }), false), { message: '', sentence: '' });
  // Before the first read nothing has failed.
  assert.deepEqual(panelTexts(counts({ published: 0, lastRunAt: null }), false), { message: '', sentence: '' });
  assert.equal(panelTexts(counts({ problem: { message: 'The key was refused.', page: 'ai' } }), false).message, 'The key was refused.');
});

test('the pill shows while stories wait and no refresh is running', () => {
  assert.equal(pillCount(null, false), 0);
  assert.equal(pillCount({ held: 0 }, false), 0);
  assert.equal(pillCount({ held: 3 }, false), 3);
  assert.equal(pillCount({ held: 3 }, true), 0);
});

test('the progress line shows only while a scoring run has a total', () => {
  const p = { index: 3, done: 2, total: 9 };
  assert.equal(isScoring(null), false);
  assert.equal(isScoring({ ...p, stage: 'analysing' }), true);
  assert.equal(isScoring({ ...p, stage: 'downloading' }), false);
  assert.equal(isScoring({ ...p, stage: 'summarising', total: 0 }), false);
});

const card = (key: string, level: 'high' | null): FeedRow =>
  ({ kind: 'card', key, compact: false, isNew: false, seen: false, reserveNote: false, moreReports: null, article: { id: `a-${key}`, level } }) as unknown as FeedRow;

test('the big work card stands only until a first read has finished, and never over a problem', () => {
  const work = (part: object, lastRunAt: string | null = null) => firstWork({ picks: 0, rows: [], progress: null, bar: { line: 'count', count: 0 }, ...part }, lastRunAt);
  const progress = { stage: 'fetching' as const, index: 0, done: 0, total: 0 };
  assert.equal(work({}), true);
  assert.equal(work({}, '2030-01-01T00:00:00Z'), false, 'a read that found nothing does not wait for ever');
  assert.equal(work({ bar: { line: 'news', count: 0 } }), false);
  assert.equal(work({ rows: [card('unread', null)], progress }), true);
  assert.equal(work({ rows: [card('unread', null)], progress }, '2030-01-01T00:00:00Z'), false);
});

test('a card counts as seen after 1.5 s on screen, also when it left before it was sent', () => {
  const pending = new Map([['long', 1000], ['short', 9000]]);
  assert.deepEqual(seenIds(pending, new Set(['left']), 10_000), ['left', 'long']);
});

test('only an unread card on screen lingers when it leaves, and it keeps its place', () => {
  const before = [card('pick', 'high'), { kind: 'divider', count: 3 } as FeedRow, card('seen', null), card('off', null), card('stays', null)];
  const now = [before[1]!, before[4]!];
  const gone = leavers(before, now, new Set(['pick', 'seen', 'stays']));
  assert.deepEqual(
    gone.map((g) => [g.row.key, g.at]),
    [['seen', 2]],
  );
  assert.deepEqual(
    withLeavers(now, gone).map((r) => (r.kind === 'card' ? r.key : r.kind)),
    ['divider', 'stays', 'seen'],
  );
});

test('the preview holds its article until that leaves the list', () => {
  const rows = [card('one', 'high'), card('two', 'high')];
  assert.equal(previewId(null, rows), 'a-one');
  assert.equal(previewId('a-two', rows), 'a-two');
  assert.equal(previewId('a-gone', rows), 'a-one');
  assert.equal(previewId('a-gone', []), null);
});

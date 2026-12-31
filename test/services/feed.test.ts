import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { killAll, ok, startServicesPod, until, world, type World } from './helpers';
import type { Child } from '../boot/helpers';
import type { FeedPage, FeedRow, FeedSort, FeedbackView } from '../../src/plugin-api';

after(killAll);

/** A pod that reads nothing on its own, with one fact. */
async function pod(w: World, fact = true): Promise<Child> {
  const p = startServicesPod(w.home);
  assert.deepEqual(await p.first, { ready: true });
  await p.ask('holdReads', true);
  await until(() => p.ask('readsRunning'), (running) => running === false, 'the first read to end');
  if (fact) await p.ask('plantFact', { statement: 'Lives in Utrecht', status: 'done', topics: [{ text: 'utrecht' }] });
  return p;
}

const story = (id: string, relevance: number, publishedHoursAgo = 1, more: object = {}) => ({ id, relevance, publishedHoursAgo, ...more });
const STORIES = [story('old', 0.9, 20), story('l', 0.45, 3), story('m', 0.65, 2), story('h', 0.85, 1), story('e', 1.05, 10)];

const open = (p: Child, session: string | null = null, q: { sort?: FeedSort; onScreen?: string[]; deepest?: string; reset?: true } = {}): Promise<FeedPage> =>
  ok(p, 'feed.open', { session, sort: q.sort ?? 'picked', deepest: q.deepest ?? null, onScreen: q.onScreen ?? [], limit: 60, ...(q.reset ? { reset: true } : {}) });
const cards = (page: FeedPage) => page.rows.filter((r): r is Extract<FeedRow, { kind: 'card' }> => r.kind === 'card');
const keys = (page: FeedPage) => page.rows.map((r) => (r.kind === 'card' ? r.key : `--${r.count}`));

async function inWorld(run: (w: World) => Promise<void>) {
  const w = await world();
  try {
    await run(w);
  } finally {
    await w.close();
  }
}

test('no fact gives no rows', () =>
  inWorld(async (w) => {
    const p = await pod(w, false);
    await p.ask('plant', [story('h', 0.85)]);
    const page = await open(p);
    assert.deepEqual([page.state, page.rows, page.total, page.bar], ['noProfile', [], 0, { line: 'count', count: 0 }]);
    await p.ask('stop');
  }));

test('the order is the app’s own, a story not read is below the line, and one turned down is nowhere', () =>
  inWorld(async (w) => {
    fs.mkdirSync(path.join(w.home, 'data'), { recursive: true });
    fs.writeFileSync(path.join(w.home, 'data', 'verdicts.json'), JSON.stringify({ stories: { gone: { verdict: 'left_out', ids: ['gone'] } }, shown: {} }));
    const p = await pod(w);
    await p.ask('plant', [...STORIES, story('u', 0, 1, { status: 'unscored', reason: '' }), story('gone', 0.95)]);
    const page = await open(p);
    assert.deepEqual([page.state, page.reset], ['ready', true]);
    // Emergency first, then by relevance halved every 12 hours, Low last, then what Mera has not read.
    assert.deepEqual(keys(page), ['e', 'h', 'm', 'old', 'l', '--1', 'u']);
    assert.deepEqual([page.total, page.picks, page.held, page.newAbove], [6, 5, 0, 0]);
    assert.deepEqual(cards(page).map((c) => c.compact), [false, false, false, false, true, false]);
    assert.deepEqual([cards(page)[0].article.id, cards(page)[0].article.level, cards(page)[5].article.note.state], ['e', 'emergency', 'notRead']);
    assert.equal(page.bar.count, 5);

    assert.deepEqual(keys(await open(p, null, { sort: 'priority' })), ['e', 'h', 'old', 'm', 'l', '--1', 'u']);
    assert.deepEqual(keys(await open(p, null, { sort: 'newest' })), ['h', 'm', 'l', 'e', 'old', '--1', 'u']);
    // A new order starts over.
    const again = await open(p, page.session, { sort: 'newest' });
    assert.ok(again.reset);
    assert.notEqual(again.session, page.session);

    const counts = await ok(p, 'feed.counts');
    assert.deepEqual([counts.analysed, counts.relevant, counts.read, counts.published], [5, 5, 0, 0]);
    assert.deepEqual(await ok(p, 'feed.refresh'), { started: false }, 'reading is held');
    await p.ask('stop');
  }));

test('an arrival lands below the screen, and a pinned order holds under newest', () =>
  inWorld(async (w) => {
    const p = await pod(w);
    await p.ask('plant', [story('h', 0.85, 1), story('m', 0.65, 2), story('l', 0.45, 3)]);
    const first = await open(p);
    const newest = await open(p, null, { sort: 'newest' });
    await p.ask('plant', [story('new', 1.05, 0)]);

    const next = await open(p, first.session, { onScreen: ['h'] });
    assert.deepEqual(keys(next), ['h', 'm', 'l', 'new']);
    assert.deepEqual([next.reset, next.held, next.newAbove], [false, 1, 1]);
    assert.ok(cards(next)[3].isNew);

    // What was on screen is seen now, and one visit keeps its own idea of what is new.
    await ok(p, 'feed.seen', ['h']);
    const again = await open(p, first.session, { reset: true });
    assert.ok(cards(again).find((c) => c.key === 'new')!.isNew, 'a new order in the same visit is not a new visit');

    assert.deepEqual(keys(await open(p, newest.session, { sort: 'newest', onScreen: ['h'] })), ['h', 'm', 'l', 'new']);
    await p.ask('stop');
  }));

test('a row keeps its place when its lead article changes, and an opened card keeps its place until reset', () =>
  inWorld(async (w) => {
    const p = await pod(w);
    await p.ask('plant', [story('h', 0.85), story('a1', 0.65, 2, { cluster: 'c1' }), story('l', 0.45, 3)]);
    const first = await open(p);
    assert.deepEqual(keys(first), ['h', 'a1', 'l']);

    await p.ask('plant', [story('a2', 1.05, 1, { cluster: 'c1' })]);
    await p.ask('deleteRow', 'a1');
    const next = await open(p, first.session);
    assert.deepEqual(keys(next), ['h', 'a1', 'l']);
    assert.equal(cards(next)[1].article.id, 'a2');

    await ok(p, 'article.opened', 'h', 'feed');
    const same = await open(p, first.session);
    assert.deepEqual(keys(same), ['h', 'a1', 'l']);
    assert.ok(cards(same)[0].article.opened);
    const fresh = await open(p, first.session, { reset: true });
    assert.ok(fresh.reset);
    assert.equal(keys(fresh).at(-1), 'h', 'a read card sinks in the next session');
    await p.ask('stop');
  }));

test('a muted publication leaves and comes back on undo, seen never replaces opened, and a restart starts over', () =>
  inWorld(async (w) => {
    let p = await pod(w);
    await p.ask('plant', [story('h', 0.85), story('m', 0.65, 2)]);
    const first = await open(p);

    const view: FeedbackView = await ok(p, 'feedback.open', 'm');
    assert.ok(view.root.rows.some((r) => r.id === 'publication_issue'));
    await ok(p, 'feedback.answer', 'm', { leaf: 'never_show', path: ['publication_issue', 'not_factual', 'never_show'] });
    const { undo } = await ok(p, 'feedback.close', 'm');
    const muted = await open(p, first.session);
    assert.deepEqual(keys(muted), ['h']);
    assert.deepEqual([muted.bar.count, (await ok(p, 'feed.counts')).relevant], [1, 1], 'a muted publication is not counted');
    await ok(p, 'undo.run', undo);
    // Shown again, the client rates it anew, so until then it waits with the stories not read.
    assert.deepEqual(keys(await open(p, first.session)), ['h', '--1', 'm']);

    await ok(p, 'article.opened', 'h', 'feed');
    await ok(p, 'feed.seen', ['h', 'm']);
    const states = await p.ask('internal', { file: 'card-state', fn: 'readCardStates' });
    assert.deepEqual([states.h.state, states.m.state], ['viewed', 'viewed'], 'an answer counts as opened too');

    await p.ask('stop');
    p = await pod(w, false);
    const again = await open(p, first.session);
    assert.ok(again.reset);
    assert.notEqual(again.session, first.session);
    await p.ask('stop');
  }));

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStories } from '../../src/services/stories';
import { call, killAll, ok, startServicesPod, world, until } from './helpers';

after(killAll);

const ARTICLES = [
  { _id: 'h1', title: 'Utrecht housing rents rise sharply', story_key: 'rent' },
  { _id: 'h2', title: 'Landlords in Utrecht lift prices', story_key: 'rent' },
  { _id: 'h3', title: 'New tram line opens near Overvecht' },
  { _id: 'h4', title: 'Hospital nurses walk out over pay' },
];
const TOPICS = { 'utrecht housing': ['h1', 'h2'], 'utrecht transport': ['h3'], 'nurse strikes': ['h4'] };

async function profile(pod: Parameters<typeof ok>[0]) {
  const a = await pod.ask('plantFact', { statement: 'Lives in Utrecht', status: 'done', topics: [{ text: 'utrecht housing' }, { text: 'utrecht transport' }] });
  await new Promise((r) => setTimeout(r, 10)); // facts come oldest first
  const b = await pod.ask('plantFact', { statement: 'Works as a nurse', status: 'done', topics: [{ text: 'nurse strikes' }] });
  return { a: a.id as string, b: b.id as string };
}

const keys = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(keys) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)]) : []);
const ids = (page: { stories: { id: string }[] }) => page.stories.map((s) => s.id);

test('news-only: every matching story once per event, judged once, a pick becomes a real pick and a story left out never does', async () => {
  const w = await world({ articles: ARTICLES, topics: TOPICS, config: { ai: undefined } });
  try {
    let pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const facts = await profile(pod);

    const first = await ok(pod, 'stories.forProfile', { peek: true });
    assert.deepEqual(ids(first), ['h1', 'h4', 'h3'], 'each topic in turn, two reports of one story shown once');
    assert.equal(first.stories[0].reports, 2);
    assert.deepEqual(first.stories[0].facts, [{ id: facts.a, statement: 'Lives in Utrecht' }]);
    assert.equal(first.stories[0].verdict, undefined);
    assert.deepEqual(keys(first).filter((k) => /description/i.test(k)), [], 'no article text');
    assert.doesNotMatch(JSON.stringify(first), /Details of/);
    const { summary } = first;
    assert.deepEqual(
      { articles: summary.articles, stories: summary.stories, merged: summary.merged, unjudged: summary.unjudged, windowHours: summary.windowHours, complete: summary.complete, languages: summary.languages, publishers: summary.publishers },
      { articles: 4, stories: 3, merged: 1, unjudged: 3, windowHours: 48, complete: true, languages: 1, publishers: 4 },
    );
    assert.deepEqual(summary.topics, [{ text: 'utrecht housing', matches: 2 }, { text: 'nurse strikes', matches: 1 }, { text: 'utrecht transport', matches: 1 }]);
    assert.deepEqual(summary.facts.map((f: any) => [f.statement, f.matched, f.picked, f.leftOut]), [['Lives in Utrecht', 2, 0, 0], ['Works as a nurse', 1, 0, 0]]);
    assert.deepEqual(ids(await ok(pod, 'stories.forProfile', { peek: true })), ['h1', 'h4', 'h3'], 'a peek records nothing');
    assert.doesNotMatch(JSON.stringify(w.data.requests), /Lives in Utrecht|Works as a nurse/, 'only topic texts leave the computer, never a fact');

    // Pages by cursor, and a cursor from nowhere says to start again.
    const one = await ok(pod, 'stories.forProfile', { peek: true, limit: 1 });
    const two = await ok(pod, 'stories.forProfile', { peek: true, limit: 1, after: one.nextCursor });
    const three = await ok(pod, 'stories.forProfile', { peek: true, limit: 1, after: two.nextCursor });
    assert.deepEqual([...ids(one), ...ids(two), ...ids(three)], ['h1', 'h4', 'h3']);
    assert.equal(three.nextCursor, undefined);
    assert.deepEqual([one, two, three].map((p) => p.summary.publishers), [4, 4, 4], 'every report of the run counts, from the first page');
    assert.equal((await call(pod, 'stories.forProfile', { after: 'feedbeef.0' })).error?.code, 'run_expired');

    assert.equal((await call(pod, 'stories.judge', [{ id: 'h1', verdict: 'picked', reason: 'Rents in Utrecht are rising.' }])).error?.code, 'bad_input', 'a pick needs a level');
    const judged = await ok(pod, 'stories.judge', [
      { id: 'h1', verdict: 'picked', level: 'high', reason: 'Rents in Utrecht, where you live, are rising.' },
      { id: 'h4', verdict: 'left_out', reason: 'A strike at a hospital you do not work at.' },
    ]);
    assert.deepEqual(judged, { saved: [{ id: 'h1', verdict: 'picked' }, { id: 'h4', verdict: 'left_out' }], already: [], refused: [] });
    // Another report of the same story, and the same story again, keep the first verdict.
    assert.deepEqual(await ok(pod, 'stories.judge', [{ id: 'h2', verdict: 'left_out', reason: 'Seen it.' }, { id: 'h4', verdict: 'picked', level: 'low', reason: 'Hospital nurses walk out.' }]), {
      saved: [],
      already: [{ id: 'h2', verdict: 'picked' }, { id: 'h4', verdict: 'left_out' }],
      refused: [],
    });
    // A pick's reason the client cannot tie to the article is refused, and the story stays unjudged.
    const refused = await ok(pod, 'stories.judge', [{ id: 'h3', verdict: 'picked', level: 'medium', reason: 'Zzyzx quorble.' }]);
    assert.deepEqual(refused.refused.map((r: any) => r.code), ['reason_not_grounded']);
    assert.equal(await pod.ask('rowStatus', 'h3'), null, 'a refused pick leaves no row, or the Feed shows it as a story to read');
    const shelves = (await ok(pod, 'facts.cards')).facts;
    assert.deepEqual(
      [facts.a, facts.b].map((id) => shelves.find((f: any) => f.id === id).stats?.high ?? 0),
      [1, 0],
      'the pick is under the fact it matched',
    );

    const picks = await ok(pod, 'suggestions.get', { since: 'all', limit: 10, peek: true });
    assert.deepEqual(
      picks.picks.map((p: any) => [p.url.split('/').pop(), p.level, p.reason, p.facts]),
      [['h1', 'high', 'Rents in Utrecht, where you live, are rising.', ['Lives in Utrecht']]],
      'the pick is one of the pod\'s own, and the story left out is no pick at any level',
    );

    // Without peek: judged stories carry their verdict, the unjudged one is recorded as shown.
    const seen = await ok(pod, 'stories.forProfile');
    assert.deepEqual(seen.stories.map((s: any) => [s.id, s.verdict?.verdict ?? null, s.verdict?.by ?? null]), [['h1', 'picked', 'assistant'], ['h4', 'left_out', 'assistant'], ['h3', null, null]]);
    assert.equal(seen.stories[0].verdict.level, 'high');
    assert.deepEqual([seen.summary.picked, seen.summary.leftOut, seen.summary.unjudged], [1, 1, 1]);
    assert.deepEqual(seen.summary.facts.map((f: any) => [f.picked, f.leftOut]), [[1, 0], [0, 1]]);
    const again = await ok(pod, 'stories.forProfile');
    assert.deepEqual(ids(again), ['h1', 'h4'], 'a story shown unjudged waits; judged ones are shown again with their verdict');
    assert.equal(again.shownBefore, 1);
    assert.deepEqual(ids(await ok(pod, 'stories.forProfile', { peek: true })), ['h1', 'h4', 'h3'], 'a peek still sees it');

    // Verdicts outlive the process.
    await pod.ask('stop');
    pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    assert.deepEqual((await ok(pod, 'stories.judge', [{ id: 'h4', verdict: 'picked', level: 'high', reason: 'Hospital nurses walk out.' }])).already, [{ id: 'h4', verdict: 'left_out' }]);
    const after = await ok(pod, 'stories.forProfile', { peek: true });
    assert.deepEqual(after.stories.map((s: any) => s.verdict?.verdict ?? null), ['picked', 'left_out', null]);
    assert.deepEqual((await ok(pod, 'suggestions.get', { since: 'all', limit: 10, peek: true })).picks.map((p: any) => p.url.split('/').pop()), ['h1']);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a story rated after a restart, before anyone asks for the news again, still stands under its fact', async () => {
  const w = await world({ articles: ARTICLES, topics: TOPICS, config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const facts = await profile(pod);
    const r = await ok(pod, 'stories.judge', [{ id: 'h1', verdict: 'picked', level: 'high', reason: `${ARTICLES.find((x: any) => x._id === 'h1')!.title}.` }]);
    assert.deepEqual(r.refused, []);
    const card = (await ok(pod, 'facts.cards')).facts.find((f: any) => f.id === facts.a);
    assert.equal(card.stats?.high, 1);
  } finally {
    await w.close();
  }
});

test('with an AI service too, a peek never records a story as shown', async () => {
  const w = await world({ articles: ARTICLES, topics: TOPICS });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true);
    await profile(pod);
    await ok(pod, 'stories.forProfile', { peek: true });
    await ok(pod, 'stories.forProfile', { peek: true });
    const first = await ok(pod, 'stories.forProfile');
    assert.equal(first.shownBefore, 0, 'the peeks recorded nothing');
    const unjudged = first.stories.filter((s: any) => !s.verdict).map((s: any) => s.id);
    assert.ok(unjudged.length > 0);
    // The pod's own reading may judge a story in between; one still unjudged is not returned again.
    const second = await ok(pod, 'stories.forProfile');
    assert.deepEqual(second.stories.filter((s: any) => !s.verdict && unjudged.includes(s.id)), []);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('without peek, a story an earlier page of the same run returned is not counted as shown before', async () => {
  const w = await world({ articles: ARTICLES, topics: TOPICS, config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await profile(pod);
    const one = await ok(pod, 'stories.forProfile', { limit: 1 });
    const two = await ok(pod, 'stories.forProfile', { limit: 1, after: one.nextCursor });
    const three = await ok(pod, 'stories.forProfile', { limit: 1, after: two.nextCursor });
    assert.deepEqual([...ids(one), ...ids(two), ...ids(three)], ['h1', 'h4', 'h3']);
    assert.deepEqual([one.shownBefore, two.shownBefore, three.shownBefore], [0, 0, 0]);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('with an AI service: a story the assistant left out is never a pick once the pod scores it, and what the pod scored counts as judged', async () => {
  // h5 shares no words or topic with h4, so no read can fold it into the story left out before it is planted as read.
  const articles = [...ARTICLES, { _id: 'h5', title: 'Library extends weekend opening hours' }];
  const w = await world({ articles, topics: { ...TOPICS, 'utrecht transport': ['h3', 'h5'] } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true);
    await profile(pod);
    assert.deepEqual((await ok(pod, 'stories.forProfile', { peek: true })).stories.map((s: any) => s.verdict ?? null), [null, null, null, null]);
    assert.deepEqual((await ok(pod, 'stories.judge', [{ id: 'h4', verdict: 'left_out', reason: 'A hospital you do not work at.' }])).saved, [{ id: 'h4', verdict: 'left_out' }]);

    // A read that began before holdReads can still be storing rows; plant only once it has finished.
    await until(() => pod.ask('readsRunning'), (r) => r === false, 'reads in flight to finish');
    // The pod's own reading then scores every story: it would pick h1 and h4, rejects h3, and h5 was read on a phone.
    await pod.ask('plant', [
      // Real, distinct headlines: the made-up ones from the ids can read as one story and fold h5 into h4.
      { id: 'h1', relevance: 0.9, title: 'Utrecht housing rents rise sharply' },
      { id: 'h4', relevance: 0.95, reason: 'Nurses like you are walking out.', title: 'Hospital nurses walk out over pay' },
      { id: 'h3', relevance: 0.1, reason: '', title: 'New tram line opens near Overvecht' },
      { id: 'h5', status: 'already_read', title: 'Library extends weekend opening hours' },
    ]);
    // The pick ledger fills from a database watcher after the write, so wait for it rather than read once.
    const picks = await until(() => ok(pod, 'suggestions.get', { since: 'all', limit: 10, peek: true }), (r: any) => r.picks.length > 0, 'the pod to number its pick');
    assert.deepEqual(picks.picks.map((p: any) => p.url.split('/').pop()), ['h1'], 'the story left out is no pick, so no notifier or phone gets it');
    assert.equal(await pod.ask('rowStatus', 'h4'), 'excluded', 'and its row is one the scorer never moves');

    const page = await ok(pod, 'stories.forProfile', { peek: true });
    assert.deepEqual(
      page.stories.map((s: any) => [s.id, s.verdict?.verdict ?? null, s.verdict?.by ?? null]),
      [['h1', 'picked', 'pod'], ['h4', 'left_out', 'assistant'], ['h3', 'left_out', 'pod'], ['h5', 'left_out', 'pod']],
    );
    assert.deepEqual([page.summary.picked, page.summary.leftOut, page.summary.unjudged], [1, 3, 0]);
    assert.equal(page.stories[3].verdict.reason, 'You have already read it.');
    // Nothing is judged twice: the pod's own verdicts stand.
    assert.deepEqual((await ok(pod, 'stories.judge', [{ id: 'h3', verdict: 'picked', level: 'high', reason: 'A new tram line opens near Overvecht.' }, { id: 'h5', verdict: 'picked', level: 'high', reason: 'Nurses union calls a strike.' }])).already, [
      { id: 'h3', verdict: 'left_out' },
      { id: 'h5', verdict: 'left_out' },
    ]);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('one fact at a time: its own stories, run and cursor, the summary counted for it alone, and nothing asked twice', async () => {
  const w = await world({ articles: ARTICLES, topics: TOPICS, config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const facts = await profile(pod);
    const asked = (op: string) => w.data.requests.filter((r: any) => r.body?.operationName === op);
    const idsAsked = () => asked('GetArticlesForTopicsByIds').flatMap((r: any) => r.body.variables.articleIds);
    const topicsAsked = () => asked('GetArticleIdsForPersona').flatMap((r: any) => r.body.variables.query.topics.map((t: any) => t.text));

    const a = await ok(pod, 'stories.forProfile', { fact: facts.a, peek: true });
    assert.deepEqual(ids(a), ['h1', 'h3'], 'only the stories this fact\'s topics matched');
    assert.deepEqual(a.stories.map((s: any) => s.facts.map((f: any) => f.id)), [[facts.a], [facts.a]]);
    assert.deepEqual(a.summary.facts.map((f: any) => [f.id, f.matched]), [[facts.a, 2]]);
    assert.deepEqual([a.summary.articles, a.summary.stories, a.summary.merged, a.summary.unjudged], [3, 2, 1, 2]);
    assert.deepEqual(topicsAsked().sort(), ['utrecht housing', 'utrecht transport']);

    const b = await ok(pod, 'stories.forProfile', { fact: facts.b, peek: true });
    assert.deepEqual(ids(b), ['h4']);
    assert.notEqual(b.run, a.run, 'each fact has its own run');
    assert.deepEqual(topicsAsked().sort(), ['nurse strikes', 'utrecht housing', 'utrecht transport'], 'the second fact asks only for its own topics');

    // Every fact at once now asks for nothing: each topic and article was fetched by a fact's run.
    const before = { topics: topicsAsked().length, ids: idsAsked().length };
    const all = await ok(pod, 'stories.forProfile', { peek: true });
    assert.deepEqual(ids(all), ['h1', 'h4', 'h3']);
    assert.deepEqual({ topics: topicsAsked().length, ids: idsAsked().length }, before);
    assert.equal(new Set(idsAsked()).size, idsAsked().length, 'no article was read twice');

    // Pages by its own cursor, which another fact cannot use.
    const one = await ok(pod, 'stories.forProfile', { fact: facts.a, peek: true, limit: 1 });
    const two = await ok(pod, 'stories.forProfile', { fact: facts.a, peek: true, limit: 1, after: one.nextCursor });
    assert.deepEqual([...ids(one), ...ids(two)], ['h1', 'h3']);
    assert.equal(two.nextCursor, undefined);
    assert.equal((await call(pod, 'stories.forProfile', { fact: facts.b, after: one.nextCursor })).error?.code, 'bad_input');
    assert.equal((await call(pod, 'stories.forProfile', { after: one.nextCursor })).error?.code, 'bad_input');
    assert.equal((await call(pod, 'stories.forProfile', { fact: 'nosuchfact' })).error?.code, 'bad_input');

    // Verdicts are shared: a story judged through every fact's run shows its verdict in the fact's run.
    await ok(pod, 'stories.judge', [{ id: 'h3', verdict: 'left_out', reason: 'Not on your route.' }]);
    const again = await ok(pod, 'stories.forProfile', { fact: facts.a, peek: true });
    assert.deepEqual(again.stories.map((s: any) => s.verdict?.verdict ?? null), [null, 'left_out']);
    assert.deepEqual(again.summary.facts.map((f: any) => [f.leftOut, f.picked]), [[1, 0]]);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a failed article read answers news_unavailable and the next call reads again; an article the server lacked is asked for again', async () => {
  const articles = [...ARTICLES];
  const w = await world({ articles, topics: { ...TOPICS, 'utrecht housing': ['h1', 'h2', 'h9'] }, config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const facts = await profile(pod);
    w.data.failNext('GetArticlesForTopicsByIds');
    const failed = await call(pod, 'stories.forProfile', { peek: true });
    assert.equal(failed.error?.code, 'news_unavailable', failed.error?.message ?? '');
    // h9 is matched but the server does not hold it yet, so its story is left out of the page.
    assert.deepEqual(ids(await ok(pod, 'stories.forProfile', { peek: true })), ['h1', 'h4', 'h3']);
    articles.push({ _id: 'h9', title: 'City council votes on rent cap' });
    const a = await ok(pod, 'stories.forProfile', { fact: facts.a, peek: true });
    assert.deepEqual(ids(a), ['h1', 'h3', 'h9'], 'a miss is not kept: the next run asks for it again');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a story that spans two facts: left out through one fact\'s lane, it is left out in the other and its other report never becomes a pick', async () => {
  // x1 and y1 are reports of one story, each matched by a topic of a different fact.
  const articles = [
    { _id: 'x1', title: 'Utrecht housing rents rise sharply', story_key: 'shared' },
    { _id: 'y1', title: 'Hospital nurses walk out over pay', story_key: 'shared' },
  ];
  const w = await world({ articles, topics: { 'utrecht housing': ['x1'], 'nurse strikes': ['y1'] } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true);
    const facts = await profile(pod);
    const a = await ok(pod, 'stories.forProfile', { fact: facts.a, peek: true });
    assert.deepEqual(ids(a), ['x1']);
    assert.deepEqual((await ok(pod, 'stories.judge', [{ id: 'x1', verdict: 'left_out', reason: 'Not about your street.' }])).saved, [{ id: 'x1', verdict: 'left_out' }]);

    const b = await ok(pod, 'stories.forProfile', { fact: facts.b, peek: true });
    assert.deepEqual(b.stories.map((s: any) => [s.id, s.verdict?.verdict ?? null, s.verdict?.by ?? null]), [['y1', 'left_out', 'assistant']]);
    assert.deepEqual((await ok(pod, 'stories.judge', [{ id: 'y1', verdict: 'picked', level: 'high', reason: 'Hospital nurses walk out.' }])).already, [{ id: 'y1', verdict: 'left_out' }]);

    await until(() => pod.ask('readsRunning'), (r) => r === false, 'reads in flight to finish');
    // The pod's own reading would pick the other report.
    await pod.ask('plant', [{ id: 'y1', relevance: 0.95, reason: 'Nurses like you are walking out.', title: 'Hospital nurses walk out over pay' }]);
    await until(() => pod.ask('rowStatus', 'y1'), (s) => s === 'excluded', 'the other report to be left out');
    assert.deepEqual((await ok(pod, 'suggestions.get', { since: 'all', limit: 10, peek: true })).picks, []);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('judge accepts 500 verdicts and refuses 501', async () => {
  const w = await world({ articles: ARTICLES, topics: TOPICS, config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const verdicts = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `x${i}`, verdict: 'left_out', reason: 'Not for me.' }));
    assert.equal((await ok(pod, 'stories.judge', verdicts(500))).saved.length, 500);
    const over = await call(pod, 'stories.judge', verdicts(501));
    assert.equal(over.error?.code, 'bad_input');
    assert.match(over.error?.message ?? '', /1 to 500/);
    // limit goes to 1000 and no further.
    assert.equal((await call(pod, 'stories.forProfile', { peek: true, limit: 1001 })).error?.code, 'bad_input');
    assert.equal((await call(pod, 'stories.forProfile', { peek: true, limit: 1000 })).error, undefined);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a cleared feed offers its picks and the stories shown again, and what was left out stays out', async () => {
  const w = await world({ articles: ARTICLES, topics: TOPICS, config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await profile(pod);
    await ok(pod, 'stories.forProfile');
    const pick = { id: 'h1', verdict: 'picked', level: 'high', reason: 'Rents in Utrecht, where you live, are rising.' };
    await ok(pod, 'stories.judge', [pick, { id: 'h4', verdict: 'left_out', reason: 'Not your hospital.' }]);
    await ok(pod, 'settings.clear', 'feed');

    const again = await ok(pod, 'stories.forProfile');
    assert.deepEqual(again.stories.map((s: any) => [s.id, s.verdict?.verdict ?? null]), [['h1', null], ['h4', 'left_out'], ['h3', null]]);
    assert.deepEqual((await ok(pod, 'stories.judge', [pick])).saved, [{ id: 'h1', verdict: 'picked' }]);
    const picks = await ok(pod, 'suggestions.get', { since: 'all', limit: 10, peek: true });
    assert.deepEqual(picks.picks.map((p: any) => p.url.split('/').pop()), ['h1']);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('clearing the verdicts forgets the reasons on disk and lets a story be judged again', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mera-verdicts-'));
  const file = path.join(dir, 'verdicts.json');
  try {
    const at = new Date().toISOString();
    fs.writeFileSync(file, JSON.stringify({ stories: { a: { verdict: 'left_out', reason: 'You moved away from Utrecht.', at, ids: ['a'] } }, shown: { b: Date.now() } }));
    let changes = 0;
    const s = createStories({ news: {} as never, profile: {} as never, file, onChange: () => changes++ });
    assert.equal(s.leftOut().size, 1);
    await s.clearVerdicts();
    assert.equal(s.leftOut().size, 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { stories: {}, shown: {} });
    assert.equal(changes, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a story and its pick stand under the fact it ranked best for, when every topic matches every story', async () => {
  const topics = { 'utrecht housing': ['h1', 'h3', 'h4'], 'utrecht transport': ['h3', 'h1', 'h4'], 'nurse strikes': ['h4', 'h1', 'h3'] };
  const w = await world({ articles: ARTICLES, topics, config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    await pod.first;
    const facts = await profile(pod);
    const page = await ok(pod, 'stories.forProfile', { peek: true });
    assert.deepEqual(page.stories.map((s: any) => [s.id, s.facts.map((f: any) => f.id)]), [['h1', [facts.a]], ['h4', [facts.b]], ['h3', [facts.a]]]);
    assert.deepEqual(page.summary.facts.map((f: any) => f.matched), [2, 1]);
    await ok(pod, 'stories.judge', [{ id: 'h4', verdict: 'picked', level: 'high', reason: 'Hospital nurses walk out over pay.' }]);
    const shelves = (await ok(pod, 'facts.cards')).facts;
    assert.deepEqual([facts.a, facts.b].map((id) => shelves.find((f: any) => f.id === id).stats?.high ?? 0), [0, 1]);
  } finally {
    await w.close();
  }
});

test('a pick whose fact was removed after the news was fetched stands under the fact that still matches it', async () => {
  const w = await world({ articles: ARTICLES, topics: { 'utrecht housing': ['h1'], 'nurse strikes': ['h4', 'h1'] }, config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    await pod.first;
    const a = await pod.ask('plantFact', { statement: 'Lives in Utrecht', status: 'done', topics: [{ text: 'utrecht housing' }] });
    const b = await pod.ask('plantFact', { statement: 'Works as a nurse', status: 'done', topics: [{ text: 'nurse strikes' }] });
    await ok(pod, 'stories.forProfile', { peek: true });
    await ok(pod, 'profile.removeFacts', [a.id]);
    const r = await ok(pod, 'stories.judge', [{ id: 'h1', verdict: 'picked', level: 'high', reason: 'Housing rents rise sharply.' }]);
    assert.deepEqual(r.refused, []);
    const card = (await ok(pod, 'facts.cards')).facts.find((f: any) => f.id === b.id);
    assert.equal(card.stats?.high, 1);
  } finally {
    await w.close();
  }
});

test('rating a story from elsewhere between two pages does not make the first page count as shown before', async () => {
  const w = await world({ articles: [...ARTICLES, { _id: 'h9', title: 'Bakery wins a prize for its bread' }], topics: TOPICS, config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    await pod.first;
    await profile(pod);
    const one = await ok(pod, 'stories.forProfile', { limit: 2 });
    assert.equal(one.shownBefore, 0);
    await ok(pod, 'stories.judge', [{ id: 'h9', verdict: 'picked', level: 'low', reason: 'Bakery wins a prize.' }]);
    assert.equal((await ok(pod, 'stories.forProfile', { limit: 2, after: one.nextCursor })).shownBefore, 0);
  } finally {
    await w.close();
  }
});

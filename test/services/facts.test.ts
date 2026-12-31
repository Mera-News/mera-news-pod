import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, killAll, ok, startServicesPod, world } from './helpers';

after(killAll);

const pause = () => new Promise((r) => setTimeout(r, 15));

async function podWith(options: Parameters<typeof world>[0] = {}) {
  const w = await world(options);
  const pod = startServicesPod(w.home);
  assert.deepEqual(await pod.first, { ready: true });
  await pod.ask('holdReads', true);
  const fact = async (statement: string, extra: object = {}) => {
    await pause();
    return pod.ask('plantFact', { statement, status: 'done', topics: [], ...extra }) as Promise<{ id: string; topicIds: string[] }>;
  };
  return { w, pod, fact };
}

test('facts come home first then newest, with counts from the stored rows', async () => {
  const { w, pod, fact } = await podWith();
  try {
    const home = await fact('lives in Utrecht', { attribute: 'location', topics: [{ text: 'utrecht canals' }] });
    const chess = await fact('follows chess', { topics: [{ text: 'chess openings' }] });
    const cycling = await fact('follows cycling', { topics: [{ text: 'gravel racing' }] });
    const rows = [
      { id: 'c1', relevance: 0.9, publishedHoursAgo: 5 },
      { id: 'c2', relevance: 0.7, publishedHoursAgo: 2 },
      { id: 'c3', relevance: 0.5, publishedHoursAgo: 3 },
      { id: 'c4', status: 'unscored', reason: '', relevance: 0, publishedHoursAgo: 4 },
      { id: 'c5', reason: '', relevance: 0.1, publishedHoursAgo: 6 },
      { id: 'c6', relevance: 0.65, publishedHoursAgo: 7 },
    ];
    await pod.ask('plant', rows);
    for (const { id } of rows) await pod.ask('patchRow', { id, raw: { matched_topics_json: JSON.stringify([{ topicId: chess.topicIds[0], text: 'chess openings' }]) } });
    await pod.ask('client', { file: 'database/services/story-impression-service', fn: 'recordOpen', args: [{ articleId: 'c6', surface: 'feed' }] });

    const { facts } = await ok(pod, 'facts.cards');
    assert.deepEqual(facts.map((f: { id: string }) => f.id), [home.id, cycling.id, chess.id]);
    const card = facts[2];
    const { newestAt, lastNewAt, ...counts } = card.stats;
    assert.deepEqual(counts, { high: 1, medium: 1, low: 1, unread: 4, waiting: 1 });
    assert.ok(Date.parse(newestAt) > Date.now() - 2.5 * 3_600_000);
    assert.equal(lastNewAt, newestAt);
    assert.deepEqual([card.title, card.statement, card.topics, card.step, card.level, card.startsAt, card.endsAt], ['Follows chess', 'Follows chess', 1, null, 'low', null, null]);
    assert.equal(facts[1].stats, null, 'a fact that never had a story');

    const page = await ok(pod, 'facts.page', chess.id, 'newest');
    const ids = (list: { id: string }[]) => list.map((a) => a.id);
    assert.deepEqual(ids(page.articles), ['c2', 'c3', 'c4', 'c1', 'c6']);
    assert.deepEqual(ids(page.discarded), ['c5']);
    assert.ok(Date.parse(page.addedAt.c1));
    assert.deepEqual(page.topics, [{ id: chess.topicIds[0], text: 'Chess openings', stories: 5 }]);
    assert.deepEqual([page.canSuggest, page.askRemoval, page.next], [true, false, null]);
    assert.equal((await ok(pod, 'facts.page', cycling.id, 'priority')).next.id, chess.id);

    const topic = await ok(pod, 'facts.topicArticles', chess.id, chess.topicIds[0]);
    assert.deepEqual([topic.topic, topic.articles.length], ['Chess openings', 5]);
    assert.equal((await call(pod, 'facts.topicArticles', chess.id, 'gone')).error?.code, 'unknown_topic');
    assert.equal((await call(pod, 'facts.page', 'gone', 'priority')).error?.code, 'unknown_fact');
  } finally {
    await w.close();
  }
});

test('a fact with no story says which step it is at', async () => {
  const card = async ({ pod }: Awaited<ReturnType<typeof podWith>>, id: string) => (await ok(pod, 'facts.page', id, 'priority')).card;
  const a = await podWith();
  try {
    const pending = await a.fact('follows sailing', { status: 'pending' });
    assert.equal((await card(a, pending.id)).step, 'finding');
  } finally {
    await a.w.close();
  }
  const b = await podWith({ config: { ai: undefined } });
  try {
    const bare = await b.fact('follows rowing');
    assert.equal((await card(b, bare.id)).step, 'noTopics');
    assert.equal((await ok(b.pod, 'facts.page', bare.id, 'priority')).canSuggest, false);
    // Nothing reads without an AI service, so a fact with topics is not waiting for news either.
    const made = await b.fact('follows sailing', { topics: [{ text: 'sailing' }] });
    const shown = await card(b, made.id);
    assert.deepEqual([shown.step, shown.work], [null, null]);
  } finally {
    await b.w.close();
  }
});

test('each edit, its reverse, and the days', async () => {
  const { w, pod, fact } = await podWith();
  try {
    const { id } = await fact('follows chess', { topics: [{ text: 'chess openings' }] });
    const edit = (change: object) => ok(pod, 'facts.edit', id, change);
    const texts = (list: { text: string }[]) => list.map((t) => t.text);

    assert.equal((await edit({ topicsAuto: false })).topicsAuto, false);
    assert.equal((await edit({ topicsAuto: true })).topicsAuto, true);

    assert.deepEqual(texts((await edit({ addTopic: 'endgames' })).topics).sort(), ['Chess openings', 'Endgames']);

    const less = await edit({ showLess: 'online cheating' });
    assert.deepEqual(texts(less.showLess), ['online cheating']);
    assert.deepEqual((await edit({ undoShowLess: less.showLess[0].id })).showLess, []);
    assert.deepEqual((await ok(pod, 'facts.page', id, 'priority')).showLess, [], 'the filter went with the chip');

    assert.equal((await edit({ level: 'low' })).card.level, 'low');
    assert.equal((await edit({ level: 'high' })).card.level, 'high');

    assert.equal((await edit({ startsAt: '2031-05-10' })).card.startsAt, '2031-05-10');
    const moved = (await edit({ endsAt: '2031-05-01' })).card;
    assert.equal(moved.endsAt, '2031-05-01');
    assert.ok(moved.startsAt <= '2031-05-01', `the start moved with the end, got ${moved.startsAt}`);
    assert.equal((await edit({ startsAt: null })).card.startsAt, null);
    assert.equal((await edit({ endsAt: null })).card.endsAt, null);
    assert.equal((await call(pod, 'facts.edit', id, { endsAt: '2020-01-01' })).error?.code, 'bad_day');
    assert.equal((await call(pod, 'facts.edit', id, { startsAt: 'soon' })).error?.code, 'bad_day');

    assert.deepEqual((await edit({ addPlace: 'NLD' })).places.map((p: { id: string }) => p.id), ['NLD']);
    assert.deepEqual((await edit({ removePlace: 'NLD' })).places, []);
    const everywhere = await edit({ anywhere: true });
    assert.deepEqual([everywhere.anywhere, everywhere.places], [true, []]);
    const placed = await edit({ addPlace: 'BEL' });
    assert.deepEqual([placed.anywhere, placed.places], [false, [{ id: 'BEL', label: 'Belgium' }]]);

    await Promise.all([edit({ addPlace: 'NLD' }), edit({ addPlace: 'DEU' })]);
    assert.deepEqual((await ok(pod, 'facts.page', id, 'priority')).places.map((p: { id: string }) => p.id).sort(), ['BEL', 'DEU', 'NLD'], 'two places added at once both stay');

    assert.equal((await call(pod, 'facts.edit', 'gone', { level: 'low' })).error?.code, 'unknown_fact');
  } finally {
    await w.close();
  }
});

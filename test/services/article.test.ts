import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, killAll, ok, startServicesPod, until, world } from './helpers';

after(killAll);

const report = (id: string, publication: string, hoursAgo: number) => ({
  _id: id,
  title: `Canal report ${id}`,
  publication_name: publication,
  country_code: 'NLD',
  language_code: 'en',
  article_url: `https://example.com/${id}`,
  pubDate: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
  story_key: 'canal',
});

test('an article by id: the pod’s pick, the server’s article, its related reports, and what was done with it', async () => {
  const w = await world({ articles: [report('s1', 'Paper One', 1), report('s2', 'Paper Two', 2), report('s3', 'Paper Three', 3)] });
  try {
    const p = startServicesPod(w.home);
    assert.deepEqual(await p.first, { ready: true });
    await p.ask('holdReads', true);
    await until(() => p.ask('readsRunning'), (running) => running === false, 'the first read to end');
    const fact = await p.ask('plantFact', { statement: 'Lives in Utrecht; since 2019', status: 'done', topics: [{ text: 'utrecht' }] });
    await p.ask('plant', [
      { id: 'a', relevance: 0.85, cluster: 'c1', factIds: [fact.id] },
      { id: 'b', relevance: 0.65, cluster: 'c1', publishedHoursAgo: 2 },
    ]);

    const pick = await ok(p, 'article.get', 'a');
    assert.deepEqual([pick.kind, pick.article.id, pick.article.level, pick.article.note.state], ['pick', 'a', 'high', 'reason']);
    assert.deepEqual(pick.moreReports.map((a: { id: string }) => a.id), ['b']);

    const plain = await ok(p, 'article.get', 's1');
    assert.deepEqual([plain.kind, plain.article.publisher, plain.article.opened], ['plain', 'Paper One', false]);
    assert.equal((await call(p, 'article.get', 'nope')).error?.code, 'unknown_article');

    const related = await ok(p, 'article.related', { id: 's1', sort: 'newest', after: null });
    assert.deepEqual([related.items.map((a: { id: string }) => a.id), related.cursor, related.restarted, related.subscribed, related.count], [['s2', 's3'], null, false, null, 2]);
    const from = await ok(p, 'article.related', { id: 's1', sort: 'oldest', after: null, from: 's2' });
    assert.deepEqual(from.items.map((a: { id: string }) => a.id), ['s2', 's3'], 'where the reader came from is first');

    assert.deepEqual(await ok(p, 'article.visits', 's1'), { publication: 'Paper One', count: 0 });
    await ok(p, 'article.visited', 's1');
    assert.deepEqual(await ok(p, 'article.visits', 's1'), { publication: 'Paper One', count: 1 });
    assert.equal((await ok(p, 'article.get', 's1')).article.opened, false, 'going on to the publisher is a visit, not an open');

    // The id comes from the address, which can name anything.
    assert.equal((await call(p, 'article.opened', 'nope', 'feed')).error?.code, 'unknown_article');
    assert.equal((await p.ask('internal', { file: 'card-state', fn: 'readCardStates' })).nope, undefined);

    await ok(p, 'article.opened', 'a', 'feed');
    assert.equal((await ok(p, 'article.get', 'a')).article.opened, true);
    const states = await p.ask('internal', { file: 'card-state', fn: 'readCardStates' });
    assert.deepEqual([states.a.state, states.a.keys], ['viewed', ['b', 'c1']]);
    await p.ask('stop');
  } finally {
    await w.close();
  }
});

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { defaultResponder } from '../../src/testing';
import { call, killAll, ok, startServicesPod, until, world } from './helpers';

after(killAll);

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

test('followed stories: follow by text, grow with reads, fold copies, page, mark seen, remove an article and unfollow', async () => {
  const articles = [
    // Two reports of one story, in two languages other than the pod's, so the older one leads.
    { _id: 't1', title: 'Tramlijn Utrecht gaat eindelijk open', title_en: 'Utrecht tram line finally opens', language_code: 'nl', story_key: 'tram', pubDate: at(-120) },
    { _id: 't2', title: 'Utrecht oeffnet die neue Strassenbahnlinie', title_en: 'Utrecht opens its new tram line', language_code: 'de', story_key: 'tram', pubDate: at(-60) },
    // Published after the follow, so it counts as new.
    { _id: 't3', title: 'Tram line delays expected all week', pubDate: at(5) },
    // Not held by the pod and with no topic, so its snapshot has the English headline only.
    { _id: 'n1', title: 'Verpleegkundigen leggen het werk neer', title_en: 'Hospital nurses walk out over pay', language_code: 'nl' },
  ];
  const w = await world({ articles, topics: { 'utrecht tram line': ['t1', 't2', 't3'] } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });

    assert.equal((await call(pod, 'followed.follow', { text: '' })).error?.code, 'bad_input');
    assert.equal((await call(pod, 'followed.follow', { text: 'x'.repeat(81) })).error?.code, 'bad_input');
    assert.equal((await call(pod, 'followed.follow', { text: 'Utrecht tram line', label: ' ' })).error?.code, 'bad_input');
    assert.equal((await call(pod, 'followed.follow', { text: 'Utrecht tram line', label: 'x'.repeat(81) })).error?.code, 'bad_input');
    assert.deepEqual(await ok(pod, 'followed.list'), { stories: [] }, 'a refused follow saves nothing');

    const followed = await ok(pod, 'followed.follow', { text: 'Utrecht tram line' });
    assert.equal(followed.state, 'followed');
    assert.match(followed.hint, /grows each time Mera News reads the news/);
    assert.deepEqual(await ok(pod, 'followed.follow', { text: 'Utrecht tram line' }), { ...followed, state: 'already', hint: followed.hint.replace('Following this story.', 'This story was already followed.') });

    // The follow starts a read, and the read grows the story.
    const grown = await until(() => ok(pod, 'followed.list'), (r: any) => r.stories[0]?.articles === 2, 'the story to grow');
    const [story] = grown.stories;
    assert.equal(story.articles, 2, 'two reports of one story count once, as in the app');
    assert.deepEqual(
      { id: story.id, title: story.title, titleIsAi: story.titleIsAi, newCount: story.newCount, status: story.status, latest: story.latest?.id },
      { id: followed.id, title: 'Utrecht tram line', titleIsAi: false, newCount: 1, status: 'active', latest: 't3' },
      'the search keeps its case and only the article published after the follow is new',
    );
    assert.equal(story.latest.url, 'https://example.com/t3', 'the list row links its latest article');

    // Following from an article the pod does not hold seeds the story with it.
    const fromArticle = await ok(pod, 'followed.follow', { text: 'Nurse strikes', label: 'Nurses walk out', fromArticleId: 'n1' });
    assert.equal(fromArticle.state, 'followed');
    const nurses = (await ok(pod, 'followed.list')).stories.find((s: any) => s.id === fromArticle.id);
    assert.deepEqual([nurses.title, nurses.titleIsAi, nurses.articles, nurses.latest?.id], ['Nurses walk out', true, 1, 'n1']);
    // A title Mera wrote can be its own search text, as a trending row's is; the headline taken as it stands is the publisher's.
    const trending = await ok(pod, 'followed.follow', { text: 'Heatwave in Spain', label: 'Heatwave in Spain' });
    const plain = await ok(pod, 'followed.follow', { text: 'Hospital nurses walk out over pay', fromArticleId: 'n1' });
    const titles = (await ok(pod, 'followed.list')).stories;
    assert.deepEqual([trending, plain].map((f: any) => titles.find((s: any) => s.id === f.id)?.titleIsAi), [true, false]);
    for (const f of [trending, plain]) await ok(pod, 'followed.unfollow', f.id);
    // A snapshot from before the original headline was kept has the English one only, so it is not labelled Dutch.
    await pod.ask('patchRow', { table: 'tracked_stories', id: fromArticle.id, raw: { member_snapshots_json: JSON.stringify([{ articleId: 'n1', title: 'Hospital nurses walk out over pay', pubDateMs: Date.now() - 60_000, languageCode: 'nl', publicationName: 'Pub n1' }]) } });
    const old = (await ok(pod, 'followed.list')).stories.find((s: any) => s.id === fromArticle.id).latest;
    assert.deepEqual([old.title, old.lang, old.titleEn], ['Hospital nurses walk out over pay', 'en', undefined]);
    assert.equal((await call(pod, 'followed.follow', { text: 'Anything', fromArticleId: 'gone' })).error?.code, 'unknown_article');
    // New articles first, then the most recently updated.
    assert.deepEqual((await ok(pod, 'followed.list')).stories.map((s: any) => [s.id, s.newCount]), [[followed.id, 1], [fromArticle.id, 0]]);

    // The link outlives the suggestion row through the kept row, whichever reason keeps it.
    await pod.ask('patchRow', { table: 'saved_article_suggestions', id: 't3', raw: { origin: 'fact_check' } });
    await pod.ask('patchRow', { id: 't3', raw: { created_at: Date.now() - 72 * 3600_000 } });

    const one = await ok(pod, 'followed.get', followed.id, { limit: 1 });
    assert.deepEqual(one.entries.map((e: any) => [e.head.id, e.copies]), [['t3', 0]]);
    assert.equal(one.entries[0].head.url, 'https://example.com/t3');
    assert.equal(one.more, true);
    const two = await ok(pod, 'followed.get', followed.id, { limit: 1, after: one.cursor });
    assert.deepEqual(two.entries.map((e: any) => [e.head.id, e.copies]), [['t1', 1]], 'two reports of one story are one entry');
    assert.deepEqual(
      { title: two.entries[0].head.title, titleEn: two.entries[0].head.titleEn, lang: two.entries[0].head.lang, url: two.entries[0].head.url },
      { title: 'Tramlijn Utrecht gaat eindelijk open', titleEn: 'Utrecht tram line finally opens', lang: 'nl', url: 'https://example.com/t1' },
    );
    assert.equal(two.cursor, null);
    assert.equal(two.more, false);
    assert.equal((await call(pod, 'followed.get', followed.id, { after: 'nonsense' })).error?.code, 'bad_input');
    assert.doesNotMatch(JSON.stringify(two), /Details of/, 'no article text');

    // Reading without markSeen leaves the shared new count; markSeen clears it after answering with it.
    assert.equal((await ok(pod, 'followed.list')).stories[0].newCount, 1);
    assert.equal((await ok(pod, 'followed.get', followed.id, { markSeen: true })).story.newCount, 1);
    assert.deepEqual((await ok(pod, 'followed.list')).stories.map((s: any) => [s.id, s.newCount]), [[fromArticle.id, 0], [followed.id, 0]]);

    // Removing one report takes the whole entry off for good, even after another read.
    assert.deepEqual(await ok(pod, 'followed.removeArticle', followed.id, 't2'), { removed: true });
    assert.equal((await call(pod, 'followed.removeArticle', followed.id, 'nope')).error?.code, 'unknown_article');
    // A read the follow started may still be going, so this one can answer busy; wait for both to end.
    await pod.ask('trigger');
    await until(() => pod.ask('readsRunning'), (r) => r === false, 'reads to finish');
    assert.deepEqual((await ok(pod, 'followed.get', followed.id)).entries.map((e: any) => e.head.id), ['t3']);

    const asked = w.data.requests.length;
    assert.deepEqual(await ok(pod, 'followed.unfollow', followed.id), { removed: true });
    assert.deepEqual((await ok(pod, 'followed.list')).stories.map((s: any) => s.id), [fromArticle.id]);
    assert.equal((await call(pod, 'followed.get', followed.id)).error?.code, 'unknown_story');
    assert.equal((await call(pod, 'followed.unfollow', followed.id)).error?.code, 'unknown_story');
    // Its search stops: the next read asks for the other story's search only.
    const searched = () => w.data.requests.slice(asked).filter((r: any) => String(r.body?.operationName).startsWith('GetArticleIdsForPersona')).flatMap((r: any) => r.body.variables.query.topics.map((t: any) => t.text));
    await until(async () => (await pod.ask('trigger'), searched()), (t) => t.length > 0, 'a read after the unfollow');
    assert.deepEqual([...new Set(searched())], ['Nurse strikes']);

    // Following from an article the pod holds, once; the same search again is the same story.
    await until(() => pod.ask('readsRunning'), (r) => r === false, 'reads to finish');
    const fromLocal = await ok(pod, 'followed.follow', { text: 'Utrecht tram opening', fromArticleId: 't1' });
    assert.equal(fromLocal.state, 'followed');
    const tram = (await ok(pod, 'followed.list')).stories.find((s: any) => s.id === fromLocal.id);
    assert.deepEqual([tram.latest.id, tram.latest.title], ['t1', 'Tramlijn Utrecht gaat eindelijk open']);
    assert.equal((await ok(pod, 'followed.follow', { text: 'Utrecht tram opening', fromArticleId: 't1' })).state, 'already');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('followed stories without an AI service: the follow is saved and the hint says it needs one to grow', async () => {
  const w = await world({ config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const followed = await ok(pod, 'followed.follow', { text: 'Utrecht tram line' });
    assert.equal(followed.state, 'followed');
    assert.match(followed.hint, /reading needs an AI service/);
    assert.deepEqual([(await ok(pod, 'followed.page', followed.id)).grows, (await ok(pod, 'followed.page', followed.id)).entries], [false, []]);
    assert.deepEqual(await ok(pod, 'followed.ideas'), { rows: [] });
    assert.deepEqual(await ok(pod, 'followed.trending'), { rows: [], settled: true });
    assert.doesNotMatch(followed.hint, /—/);
    assert.deepEqual((await ok(pod, 'followed.list')).stories.map((s: any) => [s.id, s.articles, s.latest]), [[followed.id, 0, null]]);

    // Two follows of one search at once make one story.
    const both = await Promise.all([ok(pod, 'followed.follow', { text: 'Rent cap' }), ok(pod, 'followed.follow', { text: 'Rent cap' })]);
    assert.deepEqual(both.map((f: any) => f.state).sort(), ['already', 'followed']);
    assert.equal(both[0].id, both[1].id);
    // Persian keeps its zero-width non-joiner, as a topic does.
    assert.equal((await ok(pod, 'followed.follow', { text: '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645 \u0645\u0633\u06a9\u0646' })).state, 'followed');
    assert.equal((await ok(pod, 'followed.list')).stories.length, 3);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('keep articles for: a new follow keeps 2 days, a shorter setting deletes older articles at once, gaps show', async () => {
  const w = await world({ config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const { id } = await ok(pod, 'followed.follow', { text: 'Rent cap' });
    const listed = async () => (await ok(pod, 'followed.list')).stories.find((s: any) => s.id === id);
    assert.deepEqual([(await listed()).keepFor, (await listed()).gaps], ['2d', []]);

    // A follow made before the setting existed (no value) keeps everything.
    await pod.ask('patchRow', { table: 'tracked_stories', id, raw: { keep_for: null } });
    assert.equal((await listed()).keepFor, 'always');

    const day = 24 * 3600_000;
    const snap = (articleId: string, ageMs: number) => ({ articleId, title: `Rent cap ${articleId}`, pubDateMs: ageMs < 0 ? 0 : Date.now() - ageMs, publicationName: 'Pub' });
    const gap = { fromMs: Date.now() - 5 * day, toMs: Date.now() - 4 * day };
    await pod.ask('patchRow', {
      table: 'tracked_stories',
      id,
      raw: {
        member_article_ids_json: JSON.stringify(['new', 'week', 'old', 'undated']),
        member_snapshots_json: JSON.stringify([snap('new', 3600_000), snap('week', 4 * day), snap('old', 20 * day), snap('undated', -1)]),
        check_gaps_json: JSON.stringify([gap]),
      },
    });
    assert.deepEqual((await listed()).gaps, [{ from: new Date(gap.fromMs).toISOString(), to: new Date(gap.toMs).toISOString() }]);
    const heads = async () => (await ok(pod, 'followed.get', id)).entries.map((e: any) => e.head.id).sort();
    assert.deepEqual(await heads(), ['new', 'old', 'undated', 'week']);

    assert.equal((await call(pod, 'followed.setKeepFor', id, '3d')).error?.code, 'bad_input');
    assert.equal((await call(pod, 'followed.setKeepFor', 'nope', '1w')).error?.code, 'unknown_story');
    assert.deepEqual(await heads(), ['new', 'old', 'undated', 'week'], 'a refused setting deletes nothing');

    assert.deepEqual(await ok(pod, 'followed.setKeepFor', id, '1w'), { keepFor: '1w' });
    assert.deepEqual(await heads(), ['new', 'undated', 'week'], 'older than a week goes; an unknown date stays');
    assert.equal((await listed()).gaps.length, 1, 'a gap inside the keep stays');
    await pod.ask('client', { file: 'database/services/saved-article-suggestion-service', fn: 'saveStandaloneArticle', args: [{ _id: 'week', title: 'Rent cap week', pubDate: new Date(Date.now() - 4 * day).toISOString() }] });
    assert.deepEqual(await ok(pod, 'followed.setKeepFor', id, '2d'), { keepFor: '2d' });
    assert.deepEqual(await heads(), ['new', 'undated', 'week'], 'a bookmarked article stays');
    assert.deepEqual((await listed()).gaps, [], 'a gap that ended before the keep goes');
    assert.deepEqual(await ok(pod, 'followed.setKeepFor', id, 'always'), { keepFor: 'always' });
    assert.equal((await listed()).keepFor, 'always');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a whole story: copies folded with their own source, new marks, nothing marked until seen', async () => {
  const articles = [
    { _id: 't1', title: 'Tramlijn Utrecht gaat eindelijk open', title_en: 'Utrecht tram line finally opens', language_code: 'nl', country_code: 'NLD', publication_name: 'Kade', story_key: 'tram', pubDate: at(-120) },
    { _id: 't2', title: 'Utrecht oeffnet die neue Strassenbahnlinie', title_en: 'Utrecht opens its new tram line', language_code: 'de', country_code: 'DEU', publication_name: 'Hafen', story_key: 'tram', pubDate: at(-60) },
    { _id: 't3', title: 'Tram line delays expected all week', pubDate: at(5) },
  ];
  const w = await world({ articles, topics: { 'utrecht tram line': ['t1', 't2', 't3'] } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const { id } = await ok(pod, 'followed.follow', { text: 'Utrecht tram line' });
    await until(() => ok(pod, 'followed.list'), (r: any) => r.stories[0]?.articles === 2, 'the story to grow');
    await until(() => pod.ask('readsRunning'), (r) => r === false, 'reads to finish');

    const page = await ok(pod, 'followed.page', id);
    assert.deepEqual([page.grows, page.articles, page.story.articles, page.story.newCount], [true, 2, 2, 1]);
    assert.deepEqual(page.entries.map((e: any) => [e.article.id, e.isNew, e.copies.map((c: any) => c.id)]), [['t3', true, []], ['t1', false, ['t2']]]);
    const [head, [copy]] = [page.entries[1].article, page.entries[1].copies];
    assert.deepEqual([head.title, head.titleEn, head.lang, head.country, head.publisher, head.url], ['Tramlijn Utrecht gaat eindelijk open', 'Utrecht tram line finally opens', 'nl', 'NLD', 'Kade', 'https://example.com/t1']);
    assert.deepEqual([copy.lang, copy.country, copy.publisher, copy.storyId], ['de', 'DEU', 'Hafen', id], 'a filter can match on a copy');
    assert.doesNotMatch(JSON.stringify(page), /Details of/, 'no article text');
    assert.equal((await ok(pod, 'followed.list')).stories[0].newCount, 1, 'the page marks nothing');

    assert.deepEqual(await ok(pod, 'followed.seen', id), { ok: true });
    const after = await ok(pod, 'followed.page', id);
    assert.deepEqual([after.story.newCount, after.entries.map((e: any) => e.isNew)], [0, [false, false]]);
    assert.deepEqual(await ok(pod, 'followed.seen', id), { ok: true });
    assert.equal((await call(pod, 'followed.seen', 'nope')).error?.code, 'unknown_story');
    assert.equal((await call(pod, 'followed.page', 'nope')).error?.code, 'unknown_story');

    // Removing the shown article takes its copies too.
    await ok(pod, 'followed.removeArticle', id, 't1');
    assert.deepEqual((await ok(pod, 'followed.page', id)).entries.map((e: any) => [e.article.id, e.copies]), [['t3', []]]);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('stories to follow come from real headlines: asked once, a followed one hidden, a partial list asked again after a pause', async () => {
  const articles = [
    { _id: 'h1', title: 'Utrecht tram line opens after ten years', country_code: 'NLD', pubDate: at(-60) },
    { _id: 'h2', title: 'Harbour strike stops the ferries', country_code: 'USA', pubDate: at(-30) },
  ];
  const asks: string[] = [];
  const responder = (body: any) => {
    const user = String([...body.messages].reverse().find((m: any) => m.role === 'user')?.content ?? '');
    if (user.includes('Place hints')) {
      asks.push('trending');
      // The country's headline is number 1, then the world's two; 0 is a place and is never offered.
      return JSON.stringify({ hints: [{ text: 'Utrecht tram line', headline: 1 }, { text: 'Harbour strike', headline: 3 }, { text: 'Utrecht news', headline: 0 }] });
    }
    if (user.includes('Headlines from')) {
      asks.push('ideas');
      return JSON.stringify({ national: [{ search: 'Utrecht tram line', headline: 1, kind: 'plan', news: 'months', person: 'none' }], small: [] });
    }
    return defaultResponder(body);
  };
  const w = await world({ articles, model: { responder } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await ok(pod, 'onboarding.saveCountry', 'NL');

    const today = await ok(pod, 'followed.trending');
    assert.equal(today.settled, true);
    assert.deepEqual(today.rows.map((r: any) => r.label).sort(), ['Harbour strike', 'Utrecht tram line']);
    assert.ok(today.rows.every((r: any) => r.search === r.label));
    assert.deepEqual((await ok(pod, 'followed.ideas')).rows, [{ label: 'Utrecht tram line', search: 'Utrecht tram line' }]);

    // A followed story is not offered in Trending again, and no list is asked twice at once.
    await ok(pod, 'followed.follow', { text: 'Harbour strike' });
    assert.deepEqual((await ok(pod, 'followed.trending')).rows.map((r: any) => r.label), ['Utrecht tram line']);
    await ok(pod, 'followed.ideas');
    assert.deepEqual(asks.filter((a) => a === 'trending').length, 1);

    // The ideas had no checked world stories, so they are asked again after ten minutes; Trending was whole.
    const before = asks.filter((a) => a === 'ideas').length;
    await pod.ask('later', 11 * 60_000);
    await ok(pod, 'followed.ideas');
    await ok(pod, 'followed.trending');
    assert.ok(asks.filter((a) => a === 'ideas').length > before);
    assert.equal(asks.filter((a) => a === 'trending').length, 1);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { storyFile } from '../../src/services/library';
import type { StoryPage } from '../../src/plugin-api';
import { call, killAll, ok, startServicesPod, world } from './helpers';

after(killAll);

const SAVES = 'database/services/saved-article-suggestion-service';
const later = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ids = (page: any) => page.groups.flatMap((g: any) => g.articles.map((a: any) => a.id));
const LABELS = { docTitle: 'Saved articles', docExported: 'Exported {{date}}', reasonLabel: 'Why Mera picked it', aiLabel: 'AI-generated' };

test('saved: kept copies stay out, save and move, undo keeps the saved date, groups and export', async () => {
  const w = await world({ articles: [{ _id: 'plain1', title: 'Een gewoon artikel', title_en: 'A plain article', title_en_internal_only: 'A plain article', language_code: 'nl', publication_name: 'Het Parool' }] });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true);
    const fact = await pod.ask('plantFact', { statement: 'Lives in Utrecht', status: 'ready', topics: [{ text: 'utrecht' }] });
    await pod.ask('plant', [{ id: 's1', reason: 'It is where you live.', relevance: 0.9 }]);
    await pod.ask('patchRow', { id: 's1', raw: { matched_topic_texts_json: '["utrecht"]' } });
    await pod.ask('client', { file: SAVES, fn: 'keepArticleForTrackedStory', args: [{ articleId: 'kept1', title: 'Held for a story' }] });

    const saved = await ok(pod, 'library.save', 's1', 'later');
    assert.equal(saved.saved, 'later');
    await later(10);
    await ok(pod, 'library.save', 'plain1', 'later');

    let list = await ok(pod, 'library.saved', 'later');
    assert.deepEqual(ids(list), ['plain1', 's1'], 'newest saved first, and a copy kept for a story is not a save');
    assert.equal(list.total, 2);
    assert.equal(list.groups[0].articles[0].note.state, 'notRead', 'a plain article was never read');
    assert.equal(list.groups[0].articles[0].level, null);
    assert.equal(list.groups[0].articles[1].note.text, 'It is where you live.');
    assert.equal(list.groups[0].articles[1].saved, 'later');

    const savedAt = async () => (await pod.ask('client', { file: SAVES, fn: 'loadSavedItems' })).map((i: any) => i.savedAt);
    const dates = await savedAt();

    const moved = await ok(pod, 'library.save', 's1', 'archive');
    assert.deepEqual(ids(await ok(pod, 'library.saved', 'archive')), ['s1']);
    assert.deepEqual(await savedAt(), dates, 'a move keeps the date');
    await ok(pod, 'undo.run', moved.undo);
    assert.deepEqual(ids(await ok(pod, 'library.saved', 'later')), ['plain1', 's1']);

    await later(10);
    const removed = await ok(pod, 'library.unsave', 's1');
    assert.deepEqual(ids(await ok(pod, 'library.saved', 'later')), ['plain1']);
    await ok(pod, 'undo.run', removed.undo);
    assert.deepEqual(ids(await ok(pod, 'library.saved', 'later')), ['plain1', 's1']);
    assert.deepEqual(await savedAt(), dates, 'an undone removal keeps the date it was saved');

    // Undoing a new save takes it off again.
    const fresh = await ok(pod, 'library.save', 'kept1', 'later');
    assert.equal(ids(await ok(pod, 'library.saved', 'later')).length, 3);
    await ok(pod, 'undo.run', fresh.undo);
    assert.equal((await ok(pod, 'library.saved', 'later')).total, 2);
    assert.equal(await pod.ask('rowCount', 'saved_article_suggestions'), 3, 'the copy kept for the story is still there');

    assert.equal((await call(pod, 'library.unsave', 'kept1')).error?.code, 'unknown_article', 'a kept copy is not a save');
    assert.equal((await call(pod, 'library.save', 'nowhere', 'later')).error?.code, 'unknown_article');

    await ok(pod, 'library.setGroupBy', 'priority');
    list = await ok(pod, 'library.saved', 'later');
    assert.deepEqual(list.groups.map((g: any) => g.title.key), ['relevance.a11yHigh', 'library.saved.groupNoPriority']);
    await ok(pod, 'library.setGroupBy', 'facts');
    list = await ok(pod, 'library.saved', 'later');
    assert.deepEqual(list.groups.map((g: any) => g.title), [{ text: 'Lives in Utrecht' }, { key: 'library.saved.groupOther' }]);
    assert.ok(fact.id);

    const file = await ok(pod, 'library.export', { what: 'saved', ids: ['s1'], reasons: true, images: false, format: 'markdown', labels: LABELS });
    assert.equal(file.name, 'mera-saved-articles.md');
    assert.match(file.text, /^# Saved articles\n\nExported \d{4}-\d\d-\d\d\n/);
    assert.match(file.text, /> Why Mera picked it: It is where you live\./);
    assert.doesNotMatch(file.text, /plain article/);
    const json = JSON.parse((await ok(pod, 'library.export', { what: 'saved', ids: 'all', reasons: false, images: false, format: 'json', labels: LABELS })).text);
    assert.deepEqual(json.articles.map((a: any) => [a.title, a.language, a.reason]), [['A plain article', 'nl', null], ['Zxqs1 vorpals1 glimmers1', 'en', null]]);

    const story = await ok(pod, 'followed.follow', { text: 'Plain news', fromArticleId: 'plain1' });
    const told = await ok(pod, 'library.export', { what: 'story', storyId: story.id, ids: 'all', reasons: true, images: false, format: 'json', labels: LABELS });
    assert.equal(told.name, 'mera-story.json');
    assert.deepEqual(JSON.parse(told.text).articles.map((a: any) => a.title), ['A plain article']);
  } finally {
    await w.close();
  }
});

test('story export: the head of each entry, with the link and the note of the kept copy', () => {
  const article = (id: string) => ({ id, title: `Kop ${id}`, titleEn: `Headline ${id}`, lang: 'nl', publisher: 'Het Parool', country: 'NLD', image: null, publishedAt: '2026-01-02T03:04:05.000Z' });
  const page = { story: { title: 'Tram', titleIsAi: true }, entries: [{ article: article('a1'), copies: [], isNew: false }, { article: article('a2'), copies: [article('a3')], isNew: false }] } as unknown as StoryPage;
  const kept = new Map([['a1', { article_url: 'https://news.example/a1', reason: 'You ride it.', title_en: null, image_url: null }]]);
  const q = { what: 'story' as const, ids: ['a1'], reasons: true, images: false, format: 'markdown' as const, labels: LABELS };
  const md = storyFile(page, kept, q);
  assert.equal(md.name, 'mera-story.md');
  assert.match(md.text, /^# Tram\n\n_AI-generated_\n\nExported /);
  assert.match(md.text, /## Headline a1\nHet Parool · 2026-01-02 · Dutch\nhttps:\/\/news\.example\/a1\n\n> Why Mera picked it: You ride it\./);
  assert.doesNotMatch(md.text, /a2/);
  assert.equal(JSON.parse(storyFile(page, kept, { ...q, ids: 'all', format: 'json' }).text).count, 2);
  // A filter can show a copy in place of the head.
  assert.match(storyFile(page, kept, { ...q, ids: ['a3'] }).text, /## Headline a3/);
});

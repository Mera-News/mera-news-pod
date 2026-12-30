import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { killAll, ok, startServicesPod, world } from './helpers';

after(killAll);

test('a row and a news article become what a page shows', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true);
    const fact = await pod.ask('plantFact', { statement: 'Lives in Utrecht; since 2019', status: 'done', topics: [] });
    await pod.ask('plant', [
      { id: 'reason', titleOriginal: 'Zeilen op het meer', title: 'Sailing on the lake', lang: 'nl', relevance: 0.85, factIds: [fact.id], cluster: 'c1' },
      { id: 'writing', status: 'reason_pending', reason: '', relevance: 0.65, factIds: [fact.id] },
      { id: 'unread', status: 'unscored', reason: '', relevance: 0 },
      { id: 'below', reason: '', relevance: 0.1 },
      { id: 'left', status: 'excluded', reason: '', relevance: 0.9 },
      { id: 'failed', reason: '', relevance: 0.9 },
    ]);
    const patch = (id: string, change: object) => pod.ask('patchRow', { id, patch: change });
    await patch('reason', { countryCode: 'NLD', geoTagsJson: JSON.stringify([{ city: 'den haag', countryCode: 'NLD' }]), imageUrl: 'https://img.example/1.jpg' });
    await patch('writing', { titleOriginal: null, languageCode: 'nl', imageUrl: 'http://img.example/1.jpg', articleUrl: 'http://paper.example/1' });
    await patch('unread', { articleUrl: 'javascript:alert(1)' });

    const does = (file: string, fn: string, ...args: unknown[]) => pod.ask('client', { file, fn, args });
    await does('database/services/publication-pref-ui-actions', 'setSourcePrefFromUi', { kind: 'publication', publicationName: 'Paper reason' }, 'prioritised');
    await does('database/services/story-impression-service', 'recordOpen', { articleId: 'reason', surface: 'feed' });
    for (const articleId of ['reason', 'writing']) await does('database/services/article-feedback-service', 'recordVerdictFeedback', { articleId, sentiment: 'dislike', title: 'x' });
    await does('database/services/article-feedback-service', 'recordFeedbackAnswer', 'reason', { leafId: 'l', path: ['l'], cause: 'config' }, { applied: false });
    await does('database/services/saved-article-suggestion-service', 'saveStandaloneArticle', { _id: 'n1', title: 'Regatta', article_url: 'https://paper.example/n1', source_uri: '', description: '', pubDate: new Date().toISOString() }, null, 'archive');
    const story = await ok(pod, 'followed.follow', { text: 'lake sailing', fromArticleId: 'reason' });

    const { picks, news } = await pod.ask('views', {
      hasAi: true,
      news: [
        { _id: 'n1', title: 'Regatta', title_en: 'Regatta', original_language_code: 'fr', article_url: 'https://paper.example/n1', pubDate: '2026-01-02T03:04:05Z', geo_tags: [{ region: 'loire-atlantique' }], publicationSource: { publication_name: 'La Vigie', country_code: 'FRA' } },
        { _id: 'n2', title_en: 'Only English', original_language_code: 'fr' },
      ],
    });
    const { publishedAt, ...reason } = picks.reason;
    assert.ok(Date.parse(publishedAt) > Date.now() - 2 * 3_600_000);
    assert.deepEqual(reason, {
      id: 'reason', suggestionId: 'reason', title: 'Zeilen op het meer', titleEn: 'Sailing on the lake', lang: 'nl',
      publisher: 'Paper reason', publisherId: null, country: 'NLD', place: 'Den Haag', url: 'https://example.com/reason', image: 'https://img.example/1.jpg',
      starred: true, saved: null, opened: true, feedback: true, storyId: story.id,
      level: 'high', note: { state: 'reason', text: 'Why reason matters to you.', facts: [] }, filtered: null,
    });
    const w1 = picks.writing;
    assert.deepEqual([w1.lang, w1.titleEn, w1.image, w1.url], ['en', undefined, null, 'http://paper.example/1'], 'English is never labelled with another language, and an image is https only');
    assert.deepEqual([w1.level, w1.note], ['medium', { state: 'writing', text: null, facts: ['Lives in Utrecht'] }]);
    assert.deepEqual([w1.starred, w1.opened, w1.feedback, w1.storyId], [false, false, false, null], 'a thumb with no answer is not feedback');
    assert.deepEqual([picks.unread.url, picks.unread.level, picks.unread.note.state], [null, null, 'notRead']);
    assert.deepEqual([picks.below.level, picks.below.note.state], [null, 'discarded']);
    assert.equal(picks.left.note.state, 'discarded');
    assert.equal(picks.failed.note.state, 'failed');

    assert.deepEqual(news[0], {
      id: 'n1', suggestionId: null, title: 'Regatta', lang: 'fr', publisher: 'La Vigie', publisherId: null, country: 'FRA', place: 'Loire-Atlantique', url: 'https://paper.example/n1',
      image: null, publishedAt: '2026-01-02T03:04:05.000Z', starred: false, saved: 'archive', opened: false, feedback: false, storyId: null,
    });
    assert.deepEqual([news[1].title, news[1].lang, news[1].publisher, news[1].url, news[1].publishedAt], ['Only English', 'en', '', null, null]);

    const without = (await pod.ask('views', { hasAi: false })).picks;
    assert.deepEqual([without.reason.note.state, without.writing.note.state, without.failed.note.state, without.unread.note.state], ['reason', 'off', 'off', 'notRead']);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

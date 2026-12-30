import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { killAll, ok, startServicesPod, world } from './helpers';

after(killAll);

const VISITS = 'database/services/publication-visit-service';
const visit = (articleId: string, publicationName: string, languageCode: string, hoursOld: number) => ({
  publicationName,
  countryCode: 'NLD',
  articleId,
  articleUrl: `https://news.example/${articleId}`,
  titleOriginal: `Kop ${articleId}`,
  titleEn: `Headline ${articleId}`,
  languageCode,
  pubDate: new Date(Date.now() - hoursOld * 3_600_000).toISOString(),
});

test('activity: nothing opened, then figures from planted visits, split across midnight', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home, { TZ: 'UTC' });
    assert.deepEqual(await pod.first, { ready: true });

    const empty = await ok(pod, 'activity.figures');
    assert.deepEqual(empty.cards, []);
    assert.equal(empty.opened, 0);

    for (const v of [visit('v1', 'Het Parool', 'nl', 2), visit('v2', 'HET PAROOL', 'nl', 30), visit('v3', 'The Courier', 'en', 100)]) {
      await pod.ask('client', { file: VISITS, fn: 'recordPublicationVisit', args: [v] });
    }
    // v1 was opened just before midnight, the others just after: two different days.
    const midnight = new Date().setUTCHours(0, 0, 0, 0);
    const snapshot = await ok(pod, 'display.snapshot', {});
    const rows = (snapshot.tables.publication_visits.rows ?? []) as { id: string; article_id: string }[];
    for (const row of rows) {
      await pod.ask('patchRow', { table: 'publication_visits', id: row.id, raw: { visited_at: row.article_id === 'v1' ? midnight - 1000 : midnight + 1000 } });
    }
    await ok(pod, 'followed.follow', { text: 'Utrecht tram line' });

    const f = await ok(pod, 'activity.figures');
    assert.deepEqual(f.cards, ['top', 'publications', 'languages', 'days', 'opened', 'fresh', 'now']);
    assert.equal(f.publications.length, 2, 'two casings of one name are one publication');
    assert.equal(f.publications[0].visits, 2);
    assert.equal(f.publications[0].daysAgo, 0);
    assert.deepEqual(f.countries, [{ alpha3: 'NLD', publications: 2, articles: 3 }]);
    const only = async (country: string) => (await ok(pod, 'activity.figures', { country })).publications.length;
    assert.deepEqual([await only('NLD'), await only('DEU')], [2, 0]);
    assert.deepEqual(f.languages.map((l: any) => [l.code, l.articles]), [['nl', 2], ['en', 1]]);
    assert.equal(f.days.length, 30);
    assert.deepEqual(f.days.slice(-2).map((d: any) => d.count), [1, 2]);
    assert.equal(f.days.at(-1).weekday, new Date(midnight).getUTCDay(), 'Sunday is 0');
    assert.equal(f.daysRead, 2);
    assert.equal(f.opened, 3);
    assert.equal(f.fresh.sampled, 3);
    assert.equal(f.fresh.bands.reduce((a: number, b: number) => a + b, 0), 3);
    assert.deepEqual(f.now, { saved: 0, following: 1 });

    const day = new Date(midnight - 1000).toISOString().slice(0, 10);
    const one = await ok(pod, 'activity.opened', { day });
    assert.deepEqual(one.visits.map((v: any) => v.article.id), ['v1']);
    assert.equal(one.visits[0].at, new Date(midnight - 1000).toISOString());
    assert.equal(one.visits[0].article.title, 'Kop v1');
    assert.equal(one.visits[0].article.titleEn, 'Headline v1');
    assert.deepEqual((await ok(pod, 'activity.opened', { language: 'en' })).visits.map((v: any) => v.article.id), ['v3']);
    assert.equal((await ok(pod, 'activity.opened', {})).visits.length, 3);
  } finally {
    await w.close();
  }
});

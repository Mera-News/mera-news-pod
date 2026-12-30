// The Stories page's own rules: the timeline filter, its day and gap rows, and the rows under the follow blank.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ArticleView, StoryPage } from 'mera-news-pod/plugin-api';
import { asksFor, buildRows, filterTimeline, followable, followRows, isShorter, NO_PICK, storyFilter } from '../site/components/stories/logic';

const article = (id: string, at: string | null, over: Partial<ArticleView> = {}): ArticleView => ({
  id, suggestionId: null, title: id, lang: 'en', publisher: 'The Harbour Lantern', publisherId: null, country: 'GBR', place: null,
  url: null, image: null, publishedAt: at, starred: false, saved: null, opened: false, feedback: false, storyId: 's1', ...over,
});
const entry = (a: ArticleView, copies: ArticleView[] = []): StoryPage['entries'][number] => ({ article: a, copies, isNew: false });

const dutch = { publisher: 'Het Kadeblad', country: 'NLD', lang: 'nl' };
const ENTRIES = [
  entry(article('a', '2030-01-03T10:00:00Z'), [article('a2', '2030-01-03T09:00:00Z', dutch)]),
  entry(article('b', '2030-01-02T10:00:00Z', { lang: 'iw', country: 'ISR' })),
  entry(article('c', '2030-01-01T10:00:00Z', { lang: 'und', country: null, publisher: '' })),
];

test('no filter keeps the list and counts each option once per story', () => {
  const f = filterTimeline(ENTRIES, NO_PICK);
  assert.equal(f.entries, ENTRIES);
  assert.deepEqual(f.countries.map((o) => [o.value, o.count]), [['GBR', 1], ['NLD', 1], ['ISR', 1]]);
  // 'iw' is Hebrew under its old code; 'und' is no language.
  assert.deepEqual(f.languages.map((o) => o.value), ['en', 'nl', 'he']);
  assert.deepEqual(f.publications.map((o) => [o.value, o.count]), [['The Harbour Lantern', 2], ['Het Kadeblad', 1]]);
});

test('everything chosen must be on one copy, and that copy fronts the card', () => {
  const f = filterTimeline(ENTRIES, { ...NO_PICK, country: 'NLD', language: 'nl' });
  assert.deepEqual(f.entries.map((e) => [e.article.id, e.copies.map((c) => c.id)]), [['a2', ['a']]]);
  // The British copy is English and the Dutch one Dutch: no single copy is both.
  assert.deepEqual(filterTimeline(ENTRIES, { ...NO_PICK, country: 'GBR', language: 'nl' }).entries, []);
});

test('an export takes the choices as lists', () => {
  assert.deepEqual(storyFilter(NO_PICK), undefined);
  assert.deepEqual(storyFilter({ ...NO_PICK, language: 'nl' }), { countries: [], languages: ['nl'], publications: [] });
});

test('a heading over each day, a gap at its date, an older gap last', () => {
  const rows = buildRows(
    [entry(article('a', '2030-01-05T12:00:00Z')), entry(article('b', '2030-01-05T11:00:00Z')), entry(article('c', '2030-01-02T12:00:00Z')), entry(article('d', null))],
    [{ from: '2030-01-03T00:00:00Z', to: '2030-01-04T00:00:00Z' }, { from: '2029-12-01T00:00:00Z', to: '2029-12-02T00:00:00Z' }],
    (iso) => iso.slice(0, 10),
  );
  assert.deepEqual(
    rows.map((r) => (r.kind === 'card' ? r.entry.article.id : r.kind === 'day' ? r.label : `gap ${r.from.slice(0, 10)}`)),
    ['2030-01-05', 'a', 'b', 'gap 2030-01-03', '2030-01-02', 'c', 'd', 'gap 2029-12-01'],
  );
});

test('typed words ask from 3 characters, fewer only on Return, a single Latin letter never', () => {
  assert.equal(asksFor('fe', null), false);
  assert.equal(asksFor('fer', null), true);
  assert.equal(asksFor('F1', 'F1'), true);
  assert.equal(followable('a'), false);
  assert.equal(asksFor('a', 'a'), false);
  assert.equal(followable('橋'), true);
});

test('own words stand first and the suggestions join under them', () => {
  assert.deepEqual(followRows('ferry', []), [{ label: 'ferry', search: 'ferry', fromMera: false }]);
  const rows = followRows('ferry', [
    { label: 'ferry', search: 'ferry', own: true },
    { label: 'Ferry strike', search: 'ferry strike' },
  ]);
  assert.deepEqual(rows.map((r) => r.label), ['ferry', 'Ferry strike']);
});

test('a suggestion with the same words takes the own row’s place, and eight rows is the most', () => {
  const same = followRows('ferry strike', [{ label: 'Night trains', search: 'night trains' }, { label: 'Ferry Strike', search: 'ferry strike 2030' }]);
  assert.deepEqual(same.map((r) => [r.label, r.fromMera]), [['Ferry Strike', true], ['Night trains', true]]);
  assert.equal(followRows('x y', Array.from({ length: 12 }, (_, i) => ({ label: `s${i}`, search: `s${i}` }))).length, 8);
});

test('only a shorter keep asks first', () => {
  assert.equal(isShorter('2d', '1w'), true);
  assert.equal(isShorter('1m', 'always'), true);
  assert.equal(isShorter('always', '2d'), false);
  assert.equal(isShorter('1w', '1w'), false);
});

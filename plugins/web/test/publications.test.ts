import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chosenRows, countOf, find, first20, sets, suggested, type Selection } from '../site/lib/publications';
import type { PublicationList } from '../src/reply-types';
import { publicationList } from './fixtures/news';

const list = publicationList();
const country = (code: string) => sets(list, 'country').find((s) => s.code === code)!;
const language = (code: string) => sets(list, 'language').find((s) => s.code === code)!;
const pick = (p: Partial<Selection>): Selection => ({ way: 'twenty', sets: [], rows: new Set(), addresses: [], ...p });

test('sets are every country and language, the biggest first', () => {
  const countries = sets(list, 'country');
  assert.equal(countries[0]!.code, 'USA');
  assert.equal(country('NLD').name, 'Netherlands');
  assert.equal(country('NLD').rows.length, 76);
  assert.equal(countries.reduce((n, s) => n + s.rows.length, 0), list.rows.length);
  assert.equal(language('nl').name, 'Dutch');
});

test('20 of a country are its first 20 rows, and a small country gives all it has', () => {
  assert.deepEqual(first20(list, country('NLD'), []), country('NLD').rows.slice(0, 20));
  assert.equal(first20(list, country('SVN'), []).length, 16);
});

test('20 of a language takes one from each country in turn, the reader\'s first', () => {
  const got = first20(list, language('es'), ['MEX']).map((i) => list.rows[i]![1]);
  assert.equal(got.length, 20);
  assert.deepEqual(got.slice(0, 4), ['MEX', 'ARG', 'ESP', 'MEX']);
});

test('search ignores case and accents, and finds publications, countries and languages', () => {
  const small: PublicationList = { id: 'x', rows: [['Río Courier', 'ESP', 'es', 'https://rio.example/rss', 'rio.example'], ['Harbour', 'NLD', 'nl', 'https://h.example/rss', 'haven.example']] };
  assert.deepEqual(find(small, 'RIO').publications, [0]);
  assert.deepEqual(find(small, 'haven').publications, [1]);
  assert.deepEqual(find(small, 'nether').countries.map((s) => s.code), ['NLD']);
  assert.deepEqual(find(small, 'span').languages.map((s) => s.code), ['es']);
  assert.deepEqual(find(small, '  '), { publications: [], countries: [], languages: [] });
  assert.deepEqual(find(small, 'zzz'), { publications: [], countries: [], languages: [] });
});

test('what 20 starts with: the reader\'s countries, else the browser\'s region, else its language, else English', () => {
  assert.deepEqual(suggested(list, ['BEL', 'NLD', 'BEL', 'DEU', 'FRA'], []), [{ kind: 'country', code: 'BEL' }, { kind: 'country', code: 'NLD' }, { kind: 'country', code: 'DEU' }]);
  assert.deepEqual(suggested(list, [], ['nl-NL', 'en']), [{ kind: 'country', code: 'NLD' }]);
  assert.deepEqual(suggested(list, [], ['nl']), [{ kind: 'language', code: 'nl' }]);
  assert.deepEqual(suggested(list, [], ['xx']), [{ kind: 'language', code: 'en' }]);
});

test('nothing counts twice, and pasted addresses count only when the reader chooses them', () => {
  const two = pick({ sets: [{ kind: 'country', code: 'NLD' }, { kind: 'country', code: 'SVN' }] });
  assert.equal(chosenRows(list, two, []).size, 36);
  const overlap = pick({ sets: [{ kind: 'country', code: 'NLD' }, { kind: 'language', code: 'nl' }] });
  assert.ok(chosenRows(list, overlap, ['NLD']).size < 40);
  assert.equal(chosenRows(list, pick({ way: 'all' }), []).size, 7149);
  const own = pick({ way: 'myself', rows: new Set([1, 2, 99999]), addresses: ['https://a.example'] });
  assert.equal(chosenRows(list, own, []).size, 2);
  assert.equal(countOf(list, own, []), 3);
  assert.equal(countOf(list, { ...two, addresses: ['https://a.example'] }, []), 36);
});

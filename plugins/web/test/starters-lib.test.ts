import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setName, shownSets, type StarterSet } from '../site/lib/starters';

const set = (kind: 'country' | 'language', code: string, publications: number): StarterSet => ({ selector: `${kind}:${code}`, kind, code, publications });
const filler = 'de fr es it pt pl sv da fi el tr ru uk ar he hi bn ta ja ko'.split(' ').map((code, i) => set('language', code, 500 - i));
const SETS = [set('language', 'en', 3000), set('country', 'USA', 1300), ...filler, set('country', 'GLOBAL', 140), set('country', 'NLD', 76), set('language', 'nl', 90)];
const names = (list: StarterSet[]) => list.map(setName);
const view = (o: Partial<Parameters<typeof shownSets>[1]> = {}) => shownSets(SETS, { query: '', all: false, locales: [], chosen: [], ...o });

test('a set is called by name, not by its code', () => {
  assert.deepEqual(names([set('language', 'nl', 1), set('country', 'NLD', 1), set('country', 'GLOBAL', 1), set('language', 'es_es', 1)]), ['Dutch', 'Netherlands', 'World', 'Spanish']);
});

test('a short list shows the browser\'s own language and country first, then the most published', () => {
  assert.deepEqual(names(view({ locales: ['nl-NL', 'en-US'] })).slice(0, 4), ['Dutch', 'Netherlands', 'English', 'United States']);
  assert.equal(view({ locales: ['nl-NL'] }).length, 12);
  assert.deepEqual(names(view()).slice(0, 2), ['English', 'United States']);
});

test('the rest comes by searching or showing all, and a chosen set stays in sight', () => {
  assert.deepEqual(names(view({ query: ' nether ' })), ['Netherlands']);
  assert.equal(view({ all: true }).length, SETS.length);
  assert.equal(view({ chosen: ['country:NLD'] }).at(-1)!.code, 'NLD');
  assert.equal(view({ chosen: ['language:en'] }).length, 12);
});

test('a set the browser has no name for is left out', () => {
  assert.deepEqual(names(shownSets([set('language', 'skr', 9), set('language', 'nl', 8), set('country', 'XQQ', 7)], { query: '', all: true, locales: [], chosen: [] })), ['Dutch']);
});

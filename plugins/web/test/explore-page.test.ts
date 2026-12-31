import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FoundPlaces, FoundPublications } from 'mera-news-pod/plugin-api';
import { bolded, fieldWords, joined, moved, namedIn, onReturn, placeRows, positionAfter, publicationRows, stepped, stillFits, tabAt } from '../site/components/explore/logic';
import { t } from '../site/lib/i18n';
import { hostOf, monogramHueOf, monogramOf, scoreInk } from '../site/components/publication/format';

const places: FoundPlaces = {
  countries: [{ alpha2: 'DK', name: 'Denmark', flag: 'x', open: 1 }],
  towns: [
    { place: { countryCode: 'DK', region: null, city: 'Ærø', normalized: 'aero' }, name: 'Ærø', region: null, country: 'Denmark', open: null },
    { place: { countryCode: 'NL', region: 'North Holland', city: 'Den Helder', normalized: 'den helder' }, name: 'Den Helder', region: 'North Holland', country: 'Netherlands', open: null },
  ],
  towned: true,
};
const publications: FoundPublications = {
  publications: [
    { publisherId: 'p1', name: 'Le Été', country: 'FRA', countryName: 'France', open: null },
    { publisherId: 'p2', name: 'Harbour', country: null, countryName: null, open: 0 },
  ],
};

test('the add field lists countries before towns, each with what a pick writes', () => {
  const rows = placeRows(places);
  assert.deepEqual(rows.map((r) => [r.name, r.detail, r.open]), [['Denmark', '', 1], ['Ærø', 'Denmark', null], ['Den Helder', 'North Holland, Netherlands', null]]);
  assert.deepEqual(rows[0]!.body, { kind: 'country', alpha2: 'DK' });
  assert.deepEqual(rows[1]!.body, { kind: 'place', place: places.towns[0]!.place });
  assert.deepEqual(publicationRows(publications)[0]!.body, { kind: 'publication', publisherId: 'p1', name: 'Le Été', country: 'FRA' });
});

test('earlier answers stay only while they still fit, and Return takes only a name typed in full', () => {
  const rows = placeRows(places);
  assert.deepEqual(stillFits(rows, 'den').map((r) => r.name), ['Denmark', 'Den Helder']);
  assert.deepEqual(stillFits(rows, 'aer').map((r) => r.name), ['Ærø']);
  assert.equal(namedIn(rows, ' aero ')?.name, 'Ærø');
  assert.equal(namedIn(rows, 'den'), null);
  assert.equal(namedIn(rows, ''), null);
  // Two of one name: neither is taken by itself.
  assert.equal(namedIn([rows[0]!, rows[0]!], 'denmark'), null);
});

test('the typed part of a name is bold, accents and all', () => {
  assert.deepEqual(bolded('Le Été', 'ete'), ['Le ', 'Été', '']);
  assert.deepEqual(bolded('Harbour', 'xyz'), ['Harbour', '', '']);
  assert.deepEqual(bolded('Harbour', ''), ['Harbour', '', '']);
});

test('arrows move within the list and stop at its ends', () => {
  assert.equal(stepped(-1, 1, 3), 0);
  assert.equal(stepped(0, -1, 3), 0);
  assert.equal(stepped(2, 1, 3), 2);
  assert.equal(stepped(-1, 1, 0), -1);
});

test('a move puts a tab at its new position', () => {
  assert.deepEqual(moved(['a', 'b', 'c'], 'c', 0), ['c', 'a', 'b']);
  assert.deepEqual(moved(['a', 'b', 'c'], 'a', 1), ['b', 'a', 'c']);
  assert.deepEqual(moved(['a', 'b'], 'a', 5), ['b', 'a']);
  assert.deepEqual(moved(['a', 'b'], 'z', 0), ['a', 'b']);
});

test('the address holds a position, so it follows the open tab through adds, removals and moves', () => {
  // Another tab removed before the open one, then put back.
  assert.equal(positionAfter(['w', 'nl', 'be'], ['w', 'be'], 2), 1);
  assert.equal(positionAfter(['w', 'be'], ['w', 'nl', 'be'], 1), 2);
  // A town added with its country before the open tab.
  assert.equal(positionAfter(['w', 'gb'], ['w', 'nl', 'town', 'gb'], 1), 3);
  // The open one removed: its neighbour opens.
  assert.equal(positionAfter(['w', 'nl', 'be'], ['w', 'be'], 1), 1);
  assert.equal(positionAfter(['w', 'nl'], ['w'], 1), 0);
  assert.equal(positionAfter(['a'], [], 0), 0);
  assert.deepEqual([null, '2', '9', '-1', 'x'].map((v) => tabAt(v, 3)), [0, 2, 2, 0, 0]);
});

test('a next page never repeats a row', () => {
  assert.deepEqual(joined([{ id: 'a' }], [{ id: 'a' }, { id: 'b' }, { id: 'b' }]), [{ id: 'a' }, { id: 'b' }]);
});

test('a publication keeps one letter and colour, and only its host is shown', () => {
  assert.equal(monogramOf('  het Kadeblad'), 'H');
  assert.equal(monogramOf(''), '?');
  assert.equal(monogramHueOf('Harbour'), monogramHueOf(' harbour '));
  assert.equal(hostOf('https://www.example.com/news/?x=1'), 'example.com');
  assert.equal(hostOf(null), null);
  assert.deepEqual([95, 80, 60, 10].map(scoreInk), ['var(--positive)', 'var(--ink-2)', 'var(--warning)', 'var(--ink-3)']);
});

test('Return takes a name typed in full and closes only an empty field, never throwing typed words away', () => {
  const rows = placeRows(places);
  assert.equal(onReturn(rows, ' denmark '), rows[0]);
  assert.equal(onReturn([], ''), 'close');
  assert.equal(onReturn([], 'London'), null);
  assert.equal(onReturn(rows, 'den'), null);
});

test('with its own news server the place field asks for a country and says why a town finds nothing', () => {
  assert.deepEqual(fieldWords(true, false, 'London'), { label: 'explore.setup.field', none: 'onboarding.v2.country.townNoMatch' });
  assert.deepEqual(fieldWords(true, true, 'London'), { label: 'web.explore.countryField', none: 'web.explore.countriesOnly' });
  assert.equal(fieldWords(false, true, 'Gazette').none, 'subscriptions.searchNoResults');
  // Nothing typed yet: an empty list of publications says nothing about one the reader has not named.
  assert.equal(fieldWords(false, false, '').none, null);
  assert.equal(t(fieldWords(true, true, 'x').none!), 'Your news server finds countries, not cities or towns.');
});

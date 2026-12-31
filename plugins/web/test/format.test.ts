import assert from 'node:assert/strict';
import { test } from 'node:test';
import { age, countryName, day, flag, languageName, number, shortAge, shortLanguageName } from '../site/lib/format';

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

test('how long ago, in the app\'s words', () => {
  assert.deepEqual([5_000, 5 * MINUTE, 3 * HOUR, 49 * HOUR].map((ms) => age(ago(ms))), ['Just now', '5m ago', '3h ago', '2d ago']);
  assert.deepEqual([5_000, 5 * MINUTE, 3 * HOUR, 49 * HOUR].map((ms) => shortAge(ago(ms))), ['now', '5m', '3h', '2d']);
  assert.equal(age('2020-12-28T12:00:00Z'), '28 December 2020');
  assert.deepEqual([age(null), shortAge(null), age('nonsense'), day('nonsense')], ['', '', '', '']);
});

test('days follow the reader\'s calendar, not a 24 hour window', () => {
  const now = new Date();
  const at = (days: number, hour: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, hour).toISOString();
  assert.equal(day(at(0, 0)), 'Today');
  assert.equal(day(at(1, 23)), 'Yesterday');
  assert.match(day(at(2, 12)), /^\d{1,2} \p{L}+( \d{4})?$/u);
});

test('numbers, languages, countries and flags, and an unknown code stays as it came', () => {
  assert.equal(number(9511), '9,511');
  assert.equal(languageName('nl'), 'Dutch');
  assert.equal(shortLanguageName('nl-NL'), 'Dutch');
  assert.equal(new Set(['en', 'en-US', 'en-GB'].map(languageName)).size, 3, 'lists with a row for each tag name them apart');
  assert.equal(languageName('not a code'), 'not a code');
  assert.equal(countryName('NLD'), 'Netherlands');
  assert.equal(countryName('GLOBAL'), 'Worldwide');
  assert.equal(countryName('ZZZ'), 'ZZZ');
  assert.equal(flag('NLD'), '🇳🇱');
  assert.equal(flag('ZZZ'), '');
});

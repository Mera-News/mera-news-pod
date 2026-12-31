import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FactCard } from 'mera-news-pod/plugin-api';
import { cardLines, dayFromToday, dayOfChoice, endChoices, folded, startChoices, stepStays } from '../site/components/facts/logic';
import { movesOf, STARTERS, SUBJECTS, starterText } from '../site/lib/fact-starters';

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const card = (over: Partial<FactCard> = {}): FactCard => ({
  id: 'f1', title: 'Lives in Amsterdam', statement: 'Lives in Amsterdam', topics: 6,
  stats: { high: 2, medium: 5, low: 0, unread: 4, waiting: 0, newestAt: ago(25 * 60_000), lastNewAt: ago(25 * 60_000) },
  step: null, work: null, startsAt: null, endsAt: null, level: 'low', home: false, ...over,
});
const stats = (over: Partial<NonNullable<FactCard['stats']>>) => ({ ...card().stats!, ...over });
const texts = (c: FactCard) => {
  const l = cardLines(c);
  return { second: l.words ?? l.chips.map((x) => x.text).join(' | '), third: l.third.map((x) => x.text).join(' · '), retry: l.retry };
};

test('a fact with news counts its levels, never a zero, then unread, newest and topics', () => {
  assert.deepEqual(texts(card()), { second: '2 high | 5 medium', third: '4 unread · Newest 25m ago · 6 topics', retry: false });
  assert.equal(texts(card({ level: 'high' })).third, '4 unread · Newest 25m ago · High only');
  assert.equal(texts(card({ level: 'medium', endsAt: '2030-03-04' })).third, '4 unread · Medium and high · ends 4 March 2030');
  assert.equal(texts(card({ topics: 0 })).third, '4 unread · Newest 25m ago');
});

test('nothing new, nothing scored yet and still at work each say so', () => {
  assert.deepEqual(texts(card({ stats: stats({ high: 0, medium: 0, unread: 0 }) })), { second: 'Nothing new', third: 'Last new one 25m ago · 6 topics', retry: false });
  assert.deepEqual(texts(card({ stats: stats({ high: 0, medium: 0 }) })), { second: '', third: '4 unread · Newest 25m ago · 6 topics', retry: false }, 'at rest it never says it reads');
  const reading = { kind: 'reading' as const, share: 0.2 };
  assert.deepEqual(texts(card({ work: reading, stats: stats({ high: 0, medium: 0 }) })), { second: 'Mera is reading', third: '4 unread · 6 topics', retry: false });
  assert.equal(texts(card({ work: { kind: 'writing' as const, share: 0.9 }, stats: stats({ high: 0, medium: 0 }) })).second, 'Writing the reason');
  assert.equal(texts(card({ work: reading })).third, '4 unread · Mera is reading · 6 topics');
});

test('each step says where the fact stands, and only a failed one offers to try again', () => {
  const step = (s: FactCard['step']) => texts(card({ step: s, stats: null }));
  assert.deepEqual(step('finding'), { second: 'Finding topics', third: '', retry: false });
  assert.equal(step('fetching').second, 'Fetching news');
  assert.deepEqual(step('failed'), { second: "Couldn't find topics.", third: '', retry: true });
  assert.equal(step('unloaded').second, "Couldn't load articles");
  assert.equal(step('empty').second, 'No stories for this fact in the last 48 hours yet.');
  assert.equal(step('noTopics').second, 'No topics yet. Add one, or set an AI service.');
});

test('a fact that waits for its day says only when it starts', () => {
  assert.deepEqual(texts(card({ startsAt: '2030-01-09', step: 'finding' })), { second: '', third: 'Stories start on 9 January 2030', retry: false });
});

test('the day choices: the current day leads, and the choice gives the day to save', () => {
  const now = new Date(2026, 11, 30);
  assert.equal(dayFromToday(7, now), '2027-01-06');
  assert.deepEqual(startChoices(null, '2027-02-01'), ['now', 'weekBefore', 'pick']);
  assert.deepEqual(startChoices('2027-02-01', '2027-02-01'), ['current', 'now', 'pick']);
  assert.deepEqual(startChoices('2027-02-03', null), ['current', 'now', 'pick']);
  assert.deepEqual(startChoices(null, '2027-02-01', '2027-01-15'), ['now', 'pick']);
  assert.deepEqual(endChoices(null), ['never', 'week', 'month', 'quarter', 'pick']);
  assert.deepEqual(endChoices('2027-02-01'), ['current', 'week', 'month', 'quarter', 'pick', 'never']);
  assert.equal(dayOfChoice('week', null, now), '2027-01-06');
  assert.equal(dayOfChoice('month', null, now), '2027-01-29');
  assert.equal(dayOfChoice('quarter', null, now), '2027-03-31');
  assert.equal(dayOfChoice('weekBefore', '2027-02-01', now), '2027-02-01');
  assert.equal(dayOfChoice('now', null, now), null);
  assert.equal(dayOfChoice('never', null, now), null);
});

test('the step to add the first fact stays open through its own save', () => {
  let open = false;
  const seen = (taken: boolean, empty: boolean) => (open = stepStays(open, taken, empty));
  assert.equal(seen(false, false), false, 'facts not read yet, or some are there');
  assert.equal(seen(false, true), true);
  assert.equal(seen(false, false), true, 'its fact was saved: the step still shows what to do next');
  assert.equal(seen(true, false), false, 'a fact was picked');
});

test('seven facts or more fold to five; six all show', () => {
  const n = (k: number) => Array.from({ length: k }, (_, i) => i);
  assert.deepEqual(folded(n(6), false), { shown: n(6), more: 0 });
  assert.deepEqual(folded(n(7), false), { shown: n(5), more: 2 });
  assert.deepEqual(folded(n(12), true), { shown: n(12), more: 0 });
});

test('a start fills the words before the blank, and the sample rows always keep one or two subjects', () => {
  assert.equal(starterText('I commute by {blank}'), 'I commute by ');
  assert.equal(starterText('{blank} matters to me'), ' matters to me');
  const moves = movesOf(STARTERS);
  const shown = [...moves.first];
  assert.equal(moves.steps.length, 2 * STARTERS.length);
  for (const { slot, name } of [{ slot: 0, name: shown[0]! }, ...moves.steps]) {
    shown[slot] = name;
    const subjects = shown.filter((s) => SUBJECTS.includes(s)).length;
    assert.ok(subjects >= 1 && subjects <= 2, shown.join());
    assert.equal(new Set(shown).size, 5);
  }
});

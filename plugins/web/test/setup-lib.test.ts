import assert from 'node:assert/strict';
import { test } from 'node:test';
import { areaLevel, type Area } from '../site/lib/setup';

const NONE = { live: 0, trust: 0, follow: 0, facts: 0 };
const ALL: Area[] = ['explore.add', 'explore.list', 'explore.tabs', 'stories.follow', 'stories.list', 'profile.add', 'profile.facts', 'feed.list', 'dialog', 'nav', 'other'];
const at = (step: Parameters<typeof areaLevel>[1]['step'], added = NONE, dialog = false) =>
  Object.fromEntries(ALL.map((a) => [a, areaLevel(a, { step, added }, dialog)] as const).filter(([, l]) => l !== 'off'));

test('each question lights one control at most and leaves the rest of the site off', () => {
  assert.deepEqual(at('live'), { 'explore.add': 'next', 'explore.list': 'open', 'explore.tabs': 'open' });
  assert.deepEqual(at('trust', { ...NONE, trust: 2 }), { 'explore.add': 'next', 'explore.list': 'open', 'explore.tabs': 'open' });
  assert.deepEqual(at('facts'), { 'profile.add': 'next', 'profile.facts': 'open', dialog: 'open' });
  assert.deepEqual(at('feed'), { 'feed.list': 'open' });
  assert.deepEqual(at('ending'), {});
});

test('the light goes out after the first place and while a step is open, and the control still works', () => {
  assert.equal(at('live', { ...NONE, live: 1 })['explore.add'], 'open');
  assert.equal(at('follow')['stories.follow'], 'next');
  assert.equal(at('follow', NONE, true)['stories.follow'], 'open');
  assert.equal(at('facts', NONE, true)['profile.add'], 'open');
});

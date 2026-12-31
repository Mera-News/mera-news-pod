import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asksLogin, backOf, NEXT, publishedKey, screenFor, SCREENS } from '../site/components/start/steps';
import { stillField, TILE_HALF } from '../site/components/start/still';
import { t } from '../site/lib/i18n';

test('each saved step has its screen, and setup has none', () => {
  assert.deepEqual(
    (['welcome', 'source', 'starters', 'ai', 'login', 'setup', 'done'] as const).map(screenFor),
    ['welcome', 'source', 'source', 'ai', 'login', null, null],
  );
});

test('the next screen, in order: welcome, news server, AI, start with the computer, setup', () => {
  assert.deepEqual(SCREENS.map((s) => NEXT[s]), ['source', 'ai', 'login', 'setup']);
});

test('Back goes where it works: never to the welcome, and past the AI step a connected agent skips', () => {
  const none = { ai: null, agent: false };
  const agent = { ai: null, agent: true };
  const ai = { ai: {}, agent: true };
  assert.deepEqual([backOf('welcome', none), backOf('source', none)], [null, null]);
  assert.equal(backOf('ai', none), 'source');
  assert.equal(backOf('login', none), 'ai');
  assert.equal(backOf('login', ai), 'ai');
  assert.equal(backOf('login', agent), 'source');
});

test('starting with the computer is asked once, and only where it can be turned on', () => {
  assert.equal(asksLogin(false, { available: 'yes', on: false }), true);
  assert.equal(asksLogin(true, { available: 'yes', on: false }), false);
  assert.equal(asksLogin(false, { available: 'yes', on: true }), false);
  for (const available of ['not_mac', 'not_bundled', 'other_agent', 'no_systemd']) assert.equal(asksLogin(false, { available, on: false }), false, available);
  assert.equal(asksLogin(false, null), false);
});

test("the welcome picture's field leaves the tile empty and is the same every time", () => {
  const field = stillField();
  assert.ok(field.length > 100 && field.length < 320, String(field.length));
  for (const s of field) {
    // The corners are round, so a shape may sit just inside the square there, never further in.
    assert.ok(Math.max(Math.abs(s.x - 201), Math.abs(s.y - 282)) > TILE_HALF - 20, `${s.x},${s.y}`);
    assert.ok(s.size > 0 && s.size < 20 && s.alpha > 0 && s.alpha <= 0.8);
  }
  assert.deepEqual(stillField(), field);
});

test('with its own news server the count is of the chosen publications, never of the world', () => {
  assert.equal(t(publishedKey(false, 633), { count: 633 }), 'articles published worldwide today');
  assert.equal(t(publishedKey(true, 633), { count: 633 }), 'articles from your publications');
  assert.equal(t(publishedKey(true, 1), { count: 1 }), 'article from your publications');
  assert.equal(t(publishedKey(true, 0)), 'Articles from your publications');
  assert.equal(t(publishedKey(false, undefined)), 'Articles published worldwide today');
});

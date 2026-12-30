import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardOf, ENDING, neighbour, onContinue, onScreen, SCREEN, type Question } from '../site/lib/setup-lines';
import { t } from '../site/lib/i18n';
import type { SetupState, SetupStep } from '../site/lib/api';

const CASES = {
  ai: { ai: true, agent: false, steps: ['live', 'trust', 'follow', 'facts', 'feed', 'ending'] },
  agent: { ai: false, agent: true, steps: ['live', 'trust', 'follow', 'facts', 'ending'] },
  none: { ai: false, agent: false, steps: ['live', 'trust', 'follow', 'ending'] },
} satisfies Record<string, Pick<SetupState, 'ai' | 'agent' | 'steps'>>;
const NONE = { live: 0, trust: 0, follow: 0, facts: 0 };
const state = (kind: keyof typeof CASES, step: SetupStep, added = NONE): SetupState => ({ done: false, step, added, ...CASES[kind] });
const card = (s: SetupState, asked = false) => cardOf(s as SetupState & { step: Question }, asked);
const said = (s: SetupState, asked = false) => {
  const { line, tone, more } = card(s, asked);
  return more ? [tone, line, more] : [tone, line];
};
const SHARE = 'Share anything you like, and it finds and reads the news for you.';

test('each question asks, asks if sure, and counts what was added', () => {
  const lines: [SetupStep, keyof typeof NONE, string, string, string, string][] = [
    ['live', 'live', 'Where do you want news from?', 'You can add places here. Are you sure you want to skip it?', 'Place added. Add more, or continue.', 'Places added. Add more, or continue.'],
    ['trust', 'trust', 'Which publications do you read?', 'You can add publications here. Are you sure you want to skip it?', 'Publication added. Add more, or continue.', 'Publications added. Add more, or continue.'],
    ['follow', 'follow', 'Follow stories here', 'You can follow stories here. Are you sure you want to skip it?', 'Story followed. Follow more, or continue.', 'Stories followed. Follow more, or continue.'],
    ['facts', 'facts', 'Tell Mera about yourself', 'You can tell Mera about yourself here. Are you sure you want to skip it?', 'Fact added. Add more, or continue.', 'Facts added. Add more, or continue.'],
  ];
  for (const [step, count, ask, sure, one, more] of lines) {
    for (const kind of ['ai', 'agent', 'none'] as const) {
      if (!(CASES[kind].steps as SetupStep[]).includes(step)) continue;
      const second = step === 'facts' ? [kind === 'ai' ? SHARE : 'Your AI app finds topics for it and picks your news when you ask.'] : [];
      assert.deepEqual(said(state(kind, step)), ['ask', ask, ...second]);
      assert.deepEqual(said(state(kind, step), true), ['sure', sure]);
      assert.deepEqual(said(state(kind, step, { ...NONE, [count]: 1 }), true), ['added', one]);
      assert.deepEqual(said(state(kind, step, { ...NONE, [count]: 3 })), ['added', more]);
    }
  }
  // The Feed question has nothing to add and never asks if sure.
  assert.deepEqual(said(state('ai', 'feed', { ...NONE, facts: 1 }), true), ['ask', 'Your feed lives here']);
});

test('the bar counts the questions of the case, never the last page', () => {
  const at = (kind: keyof typeof CASES, step: SetupStep) => {
    const { current, total } = card(state(kind, step));
    return `${current} of ${total}`;
  };
  assert.equal(at('ai', 'live'), '1 of 5');
  assert.equal(at('ai', 'feed'), '5 of 5');
  assert.equal(at('agent', 'facts'), '4 of 4');
  assert.equal(at('none', 'follow'), '3 of 3');
});

test('Continue asks once when nothing was added, then goes on', () => {
  assert.equal(onContinue(state('ai', 'live'), false), 'sure');
  assert.equal(onContinue(state('ai', 'live'), true), 'trust');
  assert.equal(onContinue(state('ai', 'live', { ...NONE, live: 1 }), false), 'trust');
  assert.equal(onContinue(state('ai', 'facts', { ...NONE, facts: 1 }), false), 'feed');
  // No fact: the Feed has nothing to show and is passed over.
  assert.equal(onContinue(state('ai', 'facts'), true), 'ending');
  assert.equal(onContinue(state('ai', 'feed', { ...NONE, facts: 1 }), false), 'ending');
  assert.equal(onContinue(state('none', 'follow'), true), 'ending');
  assert.equal(onContinue(state('ai', 'ending'), false), 'finish');
  // "Are you sure" was asked, then something was added: the newest answer counts, so the Feed question is not passed over.
  assert.equal(onContinue(state('ai', 'facts', { ...NONE, facts: 1 }), true), 'feed');
});

test('Back goes one question back, not from the first or from the last page', () => {
  assert.equal(neighbour(state('ai', 'live'), -1), null);
  assert.equal(neighbour(state('ai', 'follow'), -1), 'trust');
  assert.equal(neighbour(state('agent', 'facts'), -1), 'follow');
  assert.equal(neighbour(state('ai', 'feed', { ...NONE, facts: 2 }), -1), 'facts');
  assert.equal(neighbour(state('ai', 'ending'), -1), null);
});

test('each question has its screen, and a reload on it stays put', () => {
  for (const [step, url] of Object.entries(SCREEN) as [keyof typeof SCREEN, string][]) {
    const [path, search = ''] = url.split('?');
    assert.ok(onScreen(step, path!, search), step);
  }
  assert.ok(onScreen('live', '/explore', ''));
  assert.ok(onScreen('follow', '/stories/', 'add=1'));
  assert.ok(!onScreen('trust', '/explore/', 'side=places'));
  assert.ok(!onScreen('feed', '/', 'page=profile'));
  assert.ok(!onScreen('facts', '/', ''));
  assert.ok(!onScreen('live', '/', ''));
});

test('the last page names five things, each with words the site has', () => {
  assert.deepEqual(
    ENDING.map(([, key]) => t(key)),
    ['Save', 'Share', 'Activity', 'Export saved articles', 'Export reading history'],
  );
});

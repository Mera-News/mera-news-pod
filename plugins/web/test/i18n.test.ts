import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactElement } from 'react';
import { say, t, tx } from '../site/lib/i18n';

test('words are filled in, and a count picks its form, with zero its own', () => {
  assert.equal(t('nav.tabNewA11y', { label: 'Stories' }), 'Stories, new updates');
  assert.equal(t('feed.bar.articles', { count: 0, formatted: '0' }), 'No articles for you yet');
  assert.equal(t('feed.bar.articles', { count: 1, formatted: '1' }), '1 article for you');
  assert.equal(t('feed.bar.articles', { count: 9511, formatted: '9,511' }), '9,511 articles for you');
  // A count on a key with one form only uses that form.
  assert.equal(t('feed.minutesAgo', { count: 5 }), '5m ago');
  assert.equal(t('web.shell.settingsAlert'), 'Settings, your news server needs you');
});

test('a missing key fails, and the pod\'s own words fall back to their text', () => {
  assert.throws(() => t('web.shell.no_such_key'), /No words for web\.shell\.no_such_key/);
  assert.equal(say({ key: 'web.shell.no_such_key', text: 'As the pod said it' }), 'As the pod said it');
  assert.equal(say({ key: 'common.cancel', text: 'other' }), 'Cancel');
  assert.equal(say({ text: 'Only text' }), 'Only text');
  assert.equal(say({}), '');
});

test('tags wrap their part of the sentence, and a value is never read as a tag', () => {
  const parts = tx('web.shell.gate.ownPod', {}, { code: (text) => `[${text}]` }) as ReactElement<{ children: unknown }>[];
  assert.equal(parts.map((p) => (p ? p.props.children : '')).join(''), 'Running your own pod? Get a link with [mera-news-pod-web link].');
  const named = tx('sheets.alreadyFollowingIn', { name: '<story>x</story>' }, { story: (text) => `[${text}]` }) as ReactElement<{ children: unknown }>[];
  assert.equal(named.map((p) => (p ? p.props.children : '')).join(''), 'Already following in [<story>x</story>]');
});

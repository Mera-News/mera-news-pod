import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityPage, calendar, detailShown, exportIds, noteOpens, offerCopy, shareText, unreadNow } from '../site/components/library/logic';
import { packRows } from '../site/lib/share-cards';
import type { ActivityFigures, Note, Offer } from '../site/lib/api';

const figures = (cards: ActivityFigures['cards']) => ({ cards }) as ActivityFigures;

test('which cards show for given figures', () => {
  assert.deepEqual(activityPage(figures(['publications', 'days', 'top'])), { cards: ['top', 'publications', 'days'], empty: false, historyRow: false });
  // Nothing to lead with: a plain row keeps History one tap away.
  assert.deepEqual(activityPage(figures(['now'])), { cards: ['now'], empty: false, historyRow: true });
  assert.deepEqual(activityPage(figures([])), { cards: [], empty: true, historyRow: false });
});

test('which page stands in the last pane', () => {
  const some = figures(['publications']);
  assert.deepEqual(detailShown('languages', some, 1), { view: 'languages', preview: false });
  assert.deepEqual(detailShown(null, some, 3), { view: 'history', preview: true });
  assert.deepEqual(detailShown('nonsense', some, 2), { view: 'history', preview: true });
  assert.equal(detailShown(null, some, 1), null);
  assert.equal(detailShown(null, figures([]), 3), null);
  assert.equal(detailShown('history', null, 3), null);
});

const note = (type: string, opens: Note['opens']): Note => ({ id: 'n', type, unread: true, at: '2030-01-01T00:00:00Z', title: { text: 't' }, body: { text: 'b' }, opens });

test('what each note opens', () => {
  assert.deepEqual(noteOpens(note('fact_removed', { chat: 'profile', draft: 'x' })), { kind: 'chat', label: 'notifications.factRemovedAction' });
  assert.deepEqual(noteOpens(note('calibration', { chat: 'profile' })), { kind: 'chat', label: 'calibration.recalibrateChip' });
  assert.deepEqual(noteOpens(note('feedback_request', { chat: 'profile' })), { kind: 'chat', label: 'web.library.askMera' });
  assert.deepEqual(noteOpens(note('fact_check_done', { article: 'a1' })), { kind: 'article', label: 'articleDetail.readArticle', id: 'a1' });
  assert.deepEqual(noteOpens(note('facts_ended', { ended: true })), { kind: 'ended' });
  assert.deepEqual(noteOpens(note('optimisation_plan', { plan: true })), { kind: 'plan' });
  assert.equal(noteOpens(note('app_updated', null)), null);
});

const offer = (kind: Offer['kind'], takesFact = false): Offer => ({ id: 'o', kind, takesFact, summary: { key: 'x', vars: { topic: 'Trams', fact: 'I cycle' } } });

test('an offer asks before what cannot be undone', () => {
  assert.equal(offerCopy(offer('duplicate')).confirm?.danger, true);
  assert.equal(offerCopy(offer('duplicate')).yes, 'Merge');
  assert.equal(offerCopy(offer('followInstead', true)).confirm?.body, "I cycle will leave your profile, and you can't undo that. New articles on Trams will go to Followed stories.");
  assert.equal(offerCopy(offer('followInstead')).confirm?.body, 'New articles on Trams will go to Followed stories instead of your Feed.');
  assert.equal(offerCopy(offer('broad')).confirm, undefined);
  assert.equal(offerCopy(offer('broad')).no, 'Dismiss');
});

test('unread stays on screen after the page marked it read', () => {
  const first = unreadNow([], [note('calibration', null)]);
  assert.deepEqual(first, ['n']);
  assert.equal(unreadNow(first, [{ ...note('calibration', null), unread: false }]), first);
});

test('the calendar starts on Monday and shades against the busiest day', () => {
  const days = [
    { day: '2030-01-01', weekday: 2, count: 0 },
    { day: '2030-01-02', weekday: 3, count: 1 },
    { day: '2030-01-03', weekday: 4, count: 8 },
  ];
  assert.equal(calendar(days).lead, 1);
  assert.deepEqual(calendar(days).cells.map((c) => c.level), [0, 1, 4]);
  // A Sunday first stands last in the week.
  assert.equal(calendar([{ day: '2030-01-06', weekday: 0, count: 0 }]).lead, 6);
});

test('an export of everything does not send every id', () => {
  assert.equal(exportIds(['a', 'b'], new Set(['a', 'b'])), 'all');
  assert.deepEqual(exportIds(['a', 'b'], new Set(['b', 'gone'])), ['b']);
  // A filtered story: everything shown is not everything there is.
  assert.deepEqual(exportIds(['a'], new Set(['a']), true), ['a']);
});

test('a text share names where it was counted', () => {
  assert.equal(shareText('History', ['De Krant: 2 visits']), 'History\n\nDe Krant: 2 visits\n\nShared via https://mera.news\nCounted on my computer. Nothing left it.');
});

test('share pictures hold as many rows as fit, in page order', () => {
  assert.deepEqual(packRows([100, 100, 100], 220, 10), [[0, 1], [2]]);
  assert.deepEqual(packRows([500, 100], 220, 10), [[0], [1]]);
  assert.deepEqual(packRows([], 220, 10), []);
});

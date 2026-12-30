import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FeedbackRow, NoteState, PickArticle } from 'mera-news-pod/plugin-api';
import { answerFor, appendReferrer, archiveMove, feedbackHandoff, feedbackToast, headline, menuRows, noteView, relatedRows, secureUrl, shareMessage, spokenLabel } from '../site/lib/article';

const article: PickArticle = {
  id: 'a1', suggestionId: 's1', title: 'Haven gaat open', titleEn: 'Harbour opens', lang: 'nl', publisher: 'Het Kadeblad', publisherId: 'p2',
  country: 'NLD', place: 'Amsterdam', url: 'https://kade.example/a?x=1#top', image: null, publishedAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
  starred: false, saved: null, opened: false, feedback: false, storyId: null,
  level: 'high', note: { state: 'reason', text: 'Because you live in Amsterdam.', facts: [] }, filtered: null,
};
const facts = ['Lives in Amsterdam', 'Has a boat'];

test('every note state has its own caption, and the matched facts stand in only while there is no reason', () => {
  const of = (state: NoteState) => noteView({ state, text: state === 'reason' ? 'Because.' : null, facts: state === 'reason' ? [] : facts });
  const joined = 'Lives in Amsterdam · Has a boat';
  assert.deepEqual(of('reason'), { box: true, icon: 'auto-awesome', glyph: null, caption: 'AI-generated', body: 'Because.' });
  assert.deepEqual(of('writing'), { box: true, icon: null, glyph: 'pen', caption: 'Writing the reason', body: joined });
  assert.deepEqual(of('paused'), { box: true, icon: 'pause-circle-outline', glyph: null, caption: 'Reasons paused for today', body: joined });
  assert.deepEqual(of('off'), { box: true, icon: 'toggle-off', glyph: null, caption: 'Reasons off in Settings', body: joined });
  assert.deepEqual(of('failed'), { box: true, icon: 'error-outline', glyph: null, caption: "Couldn't write the reason", body: joined });
  assert.deepEqual(of('discarded'), { box: true, icon: 'filter-alt', glyph: null, caption: 'Discarded by Mera', body: joined });
  assert.deepEqual(of('notRead'), { box: false, icon: null, glyph: null, caption: null, body: "Mera hasn't read this yet." });
  assert.deepEqual(of('reading'), { box: false, icon: null, glyph: 'sheet', caption: null, body: 'Mera is reading' });
});

test('a card says its headline, publication, age, priority, place, language, note and other reports', () => {
  assert.equal(headline(article), 'Harbour opens');
  assert.equal(headline({ ...article, title: '', titleEn: undefined }), 'News Cluster');
  assert.equal(spokenLabel(article, { note: true, moreReports: 2 }), 'Harbour opens, Het Kadeblad, 3h ago, High priority, Amsterdam, Dutch, AI-generated, Because you live in Amsterdam., 2 more reports');
  // A small card shows no note, so it says none; nothing empty leaves a comma behind.
  assert.equal(spokenLabel({ ...article, level: null, place: null, lang: 'und', publishedAt: null }, { moreReports: 0, label: 'Opened' }), 'Harbour opens, Het Kadeblad, Opened');
});

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

test('which rows the menu shows', () => {
  // Small cards have no row of buttons, so the menu carries three of them.
  assert.deepEqual(ids(menuRows(article, true)), ['feedback', 'save', 'share', 'archive', 'follow', 'source', 'support']);
  assert.deepEqual(ids(menuRows(article, false)), ['archive', 'follow', 'source', 'support']);
  assert.deepEqual(ids(menuRows({ ...article, url: null, publisher: '', publisherId: null }, true)), ['feedback', 'save', 'archive', 'follow', 'support']);
  const kept = menuRows({ ...article, saved: 'later', feedback: true, storyId: 'st1' }, true);
  assert.deepEqual(kept.map((r) => [r.icon, r.label]).slice(0, 5), [
    ['feedback', "What's wrong with this story?"], ['bookmark', 'Remove from saved'], ['ios-share', 'Share'], ['archive', 'Move to Archive'], ['track-changes', 'Following this story'],
  ]);
  assert.deepEqual([archiveMove(null).list, archiveMove('later').list, archiveMove('archive').list], ['archive', 'archive', 'later']);
});

test('a link that leaves says where it came from, and only a secure one is offered', () => {
  assert.equal(appendReferrer('https://kade.example/a?x=1#top', 'share'), 'https://kade.example/a?x=1&utm_source=mera.news&utm_medium=share#top');
  assert.equal(appendReferrer('https://kade.example/a?utm_source=own'), 'https://kade.example/a?utm_source=own');
  assert.equal(secureUrl('http://kade.example/a'), null);
  assert.equal(shareMessage({ ...article, url: 'https://kade.example/a' }), 'Harbour opens\n\nhttps://kade.example/a?utm_source=mera.news&utm_medium=share\n\nShared via https://mera.news');
});

test('an answer shows on the row that led to it, and closing says what was saved', () => {
  const less: FeedbackRow = { id: 'less', icon: 'remove', label: {}, leaf: 'less' };
  const profile: FeedbackRow = { id: 'profile', icon: 'edit', label: {}, opens: { id: 'p', title: {}, rows: [less] } };
  const answers = [{ leaf: 'less', said: { text: 'Less for this' } }];
  assert.deepEqual(answerFor(profile, answers), { text: 'Less for this' });
  assert.equal(answerFor({ id: 'x', icon: 'lock', label: {}, leaf: 'paywalled' }, answers), null);
  assert.equal(feedbackToast({ changed: 2, mistakes: 0 }), '2 changes saved');
  assert.equal(feedbackToast({ changed: 0, mistakes: 1 }), "Mera's mistake noted");
  assert.equal(feedbackToast({ changed: 1, mistakes: 2 }), '1 change saved · 2 mistakes noted');
  assert.equal(feedbackToast({ changed: 0, mistakes: 0 }), 'Feedback saved');
});

test('of the places, only the picked one shows the answer, and Tell Mera takes along every answer with its question', () => {
  const place = (id: string, text: string): FeedbackRow => ({ id, icon: 'location-on', label: { text }, leaf: 'wrong_place' });
  const [nl, de] = [place('NL', 'Netherlands'), place('DE', 'Germany')];
  const root = { id: 'root', title: {}, rows: [{ id: 'wrong_place', icon: 'location-on', label: { text: 'Wrong place for me' }, opens: { id: 'wrong_place', title: {}, rows: [nl!, de!] } }] };
  const answers = [{ leaf: 'wrong_place', said: { text: 'Germany' }, cause: 'config' as const }];
  assert.equal(answerFor(nl!, answers), null);
  assert.deepEqual(answerFor(de!, answers), { text: 'Germany' });
  assert.deepEqual(feedbackHandoff(root, answers, 'Anything else?', 'Lives in Amsterdam'), {
    answers: [{ cause: 'config', question: 'Wrong place for me', answer: 'Germany' }], screen: 'Anything else?', fact: 'Lives in Amsterdam',
  });
});

test('related coverage lists where the reader came from first, then the other reports, each once', () => {
  const of = (...list: string[]) => list.map((id) => ({ ...article, id }));
  assert.deepEqual(ids(relatedRows(of('r1', 'r2'), of('r2', 'from', 'r3', 'a1'), 'a1', 'from')), ['from', 'r1', 'r2', 'r3']);
});

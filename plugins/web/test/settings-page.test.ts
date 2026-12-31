import assert from 'node:assert/strict';
import { test } from 'node:test';
import { updateRow } from '../site/components/settings/computer';
import { canListModels, intervalChoices, localHost, placeOf, reportUrl, statusCard, tableName } from '../site/components/settings/logic';
import type { StatusReply } from '../src/reply-types';
import { STATUS } from './helpers';

const status = (over: Partial<StatusReply> = {}): StatusReply => ({
  ...STATUS, reading: 'on', lastRunAt: new Date(2026, 11, 30, 9, 5).toISOString(), nextReadAt: new Date(2026, 11, 30, 9, 35).toISOString(),
  ai: { host: 'ai.example', model: 'm', relevanceModel: 'm', reasons: true },
  agent: false, version: '0.5.0', firstRun: { step: 'done', setup: { done: true, step: 'ending' } }, ...over,
});
const card = (over: Partial<StatusReply> = {}, offline = false) => {
  const c = statusCard(status(over), offline)!;
  return [c.line, c.actions.join(' '), c.page];
};

test('the status line and its controls for each pod state', () => {
  assert.deepEqual(card({ readingNow: true }), ['Mera is reading the news', 'pause', null]);
  assert.deepEqual(card(), ['Last read 09:05. Next 09:35.', 'read pause', null]);
  assert.deepEqual(card({ lastRunAt: null }), ['Next read 09:35.', 'read pause', null]);
  assert.deepEqual(card({ lastRunAt: null, nextReadAt: null }), ['Not read yet', 'read pause', null]);
  assert.deepEqual(card({ reading: 'paused' }), ['Reading is paused', 'resume', null]);
  assert.deepEqual(card({ reading: 'pausing', readingNow: true }), ['Reading is paused', 'resume', null]);
  assert.deepEqual(card({ ai: null, reading: 'paused' }), ['Mera needs an AI service to pick your news', 'addAi', null]);
  assert.deepEqual(card({ ai: null, reading: 'paused', agent: true }), ['Your AI app picks your news', '', 'apps']);
  assert.deepEqual(card({}, true), ['Mera News is not running', 'retry', null]);
  assert.deepEqual(statusCard(null, true)?.actions, ['retry']);
  assert.equal(statusCard(null, false), null);
});

test('one line per problem the person can fix, each with the screen that fixes it', () => {
  const problems: StatusReply['problems'] = [
    { code: 'no_ai_service', who: 'person', fix: 'said by the state line' },
    { code: 'no_topics', who: 'assistant', fix: 'for the AI app' },
    { code: 'ai_key_refused', who: 'person', fix: 'Key refused.' },
    { code: 'data_key_refused', who: 'person', fix: 'News key refused.' },
    { code: 'picks_history_reset', who: 'person', fix: 'History moved.' },
  ];
  assert.deepEqual(statusCard(status({ problems }), false)!.problems.map((p) => [p.text, p.page]), [['Key refused.', 'ai'], ['News key refused.', 'server'], ['History moved.', null]]);
  assert.deepEqual(statusCard(status({ problems }), true)!.problems, []);
});

test('the address names the row, the screen and the third level', () => {
  const at = (query: string, panes: number, own = false) => {
    const q = new URLSearchParams(query);
    const p = placeOf((k) => q.get(k), panes, own);
    return [p.screen, p.row, p.detail, p.depth];
  };
  assert.deepEqual(at('', 1), [null, null, null, 0]);
  assert.deepEqual(at('', 3), ['display', 'display', null, 0]);
  assert.deepEqual(at('page=nonsense', 2), ['display', 'display', null, 0]);
  assert.deepEqual(at('page=source', 2), ['source', 'server', null, 1]);
  assert.deepEqual(at('page=server', 3, true), ['server', 'server', 'publications', 1]);
  assert.deepEqual(at('page=server&view=publications', 2, true), ['server', 'server', 'publications', 2]);
  assert.deepEqual(at('page=server&view=publications', 2), ['server', 'server', null, 1]);
  assert.deepEqual(at('page=data', 3), ['data', 'data', null, 1]);
  assert.deepEqual(at('page=data&view=tables&table=facts', 2), ['data', 'data', 'tables', 2]);
  assert.deepEqual(at('page=guides&guide=article', 1), ['guides', 'guides', 'guide', 2]);
});

test('the reading intervals keep a stored value that is not one of them', () => {
  assert.deepEqual(intervalChoices(30).map((c) => c.label), ['15 minutes', '30 minutes', '1 hour', '3 hours', '1 day']);
  assert.deepEqual(intervalChoices(45).map((c) => c.label), ['15 minutes', '30 minutes', '45 minutes', '1 hour', '3 hours', '1 day']);
});

test('only an AI service on this computer keeps what is written here', () => {
  assert.deepEqual(['127.0.0.1:11434', 'localhost', '[::1]:8080', 'ai.example', 'localhost.example'].map(localHost), [true, true, true, false, false]);
});

test('a bug report carries the version and the problem codes, never a sentence', () => {
  const url = new URL(reportUrl('0.5.0', [{ code: 'ai_key_refused', who: 'person', fix: 'secret words' }]));
  assert.equal(url.origin + url.pathname, 'https://github.com/Mera-News/mera-news-pod/issues/new');
  assert.equal(url.searchParams.get('body'), 'Version: 0.5.0\nProblems: ai_key_refused\n\n');
  assert.equal(new URL(reportUrl(null, [])).searchParams.get('body'), 'Version: unknown\nProblems: none\n\n');
});

test('a table is named in plain words', () => {
  assert.equal(tableName('facts'), 'Things Mera knows about you');
  assert.equal(tableName('tracked_stories'), 'Followed stories');
  assert.equal(tableName('some_new_table'), 'Some new table');
});

test('what the Update row says, and when the page starts to wait for the new version', () => {
  const state = { supervised: true, version: '1.0.0', latest: '1.1.0', failed: null, updating: null, error: null };
  const running = { ...state, updating: { version: '1.1.0', doneBytes: 0, bytes: null } };
  const offline = new Error('Mera News is not running.');
  assert.deepEqual(updateRow(state, null, false), { busy: false, caption: 'A new version is ready', error: null, gone: false });
  assert.deepEqual(updateRow(state, null, true), { busy: true, caption: 'Downloading the update', error: null, gone: false });
  assert.deepEqual(updateRow(running, null, false), { busy: true, caption: 'Downloading the update', error: null, gone: false });
  assert.deepEqual(updateRow({ ...running, updating: { version: '1.1.0', doneBytes: 12_300_000, bytes: 80_000_000 } }, null, false).caption, 'Downloading the update. 12 of 80 MB');
  assert.deepEqual(updateRow({ ...state, error: 'The download stopped.' }, null, true), { busy: false, caption: 'A new version is ready', error: 'The download stopped.', gone: false });
  // The pod stopped answering while it was updating: it is switching.
  assert.equal(updateRow(running, offline, false).gone, true);
  assert.equal(updateRow(state, offline, true).gone, true);
  assert.equal(updateRow(state, offline, false).gone, false);
});

test('the models of a service on this computer are listed with no key, also under Other', () => {
  assert.equal(canListModels('127.0.0.1:11434', '', false, false), true);
  assert.equal(canListModels('localhost:1234', '', false, false), true);
  assert.equal(canListModels('ai.example', '', false, false), false);
  assert.equal(canListModels('ai.example', 'key', false, false), true);
  assert.equal(canListModels('ai.example', '', true, false), true);
  assert.equal(canListModels('', 'key', false, true), false);
});

test('places that are not loaded have no screen that could load them, so no Fix', () => {
  const problems: StatusReply['problems'] = [{ code: 'places_not_loaded', who: 'person', fix: 'No places.' }];
  assert.deepEqual(statusCard(status({ problems }), false)!.problems, [{ code: 'places_not_loaded', text: 'No places.', page: null }]);
});

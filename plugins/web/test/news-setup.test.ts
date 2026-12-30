import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loginAsked, nextMove, noteLoginAsked, readDraft, saveDraft, type Draft } from '../site/lib/news-setup';
import type { NewsServerView, Reads, SourcesReply } from '../src/reply-types';
import { newsScene, publicationList, type NewsScene } from './fixtures/news';

const list = publicationList();
const nld = list.rows.flatMap((r, i) => (r[1] === 'NLD' ? [i] : [])).slice(0, 20);
const draft = (p: Partial<Draft> = {}): Draft => ({
  list: list.id, screen: 'progress', selection: { way: 'twenty', sets: [{ kind: 'country', code: 'NLD' }], rows: new Set(), addresses: [] },
  everyMinutes: 30, startWithComputer: true, mine: ['NLD'], ...p,
});
const move = (d: Draft, server: NewsServerView, source: Reads['/api/news-source/'], sources: SourcesReply | null) => {
  const first = nextMove(d, server, source, sources, list);
  // A reload and a second look say the same.
  assert.deepEqual(nextMove(d, server, source, sources, list), first);
  return first;
};
const at = (scene: NewsScene, d = draft()) => {
  const r = newsScene(scene, { ai: true });
  return move(d, r.server, r.get['/api/news-source/'], r.refused['/api/sources/'] ? null : r.get['/api/sources/']);
};

/** The store's answer with these rows loaded. */
function loaded(rows: number[], p: Partial<SourcesReply['status']> = {}, status = 'ok'): SourcesReply {
  const base = newsScene('own', { ai: true }).get['/api/sources/'];
  return { feeds: rows.map((i) => ({ ...base.feeds[0]!, id: `f${i}`, url: list.rows[i]![3], status })), status: { ...base.status, ...p } };
}
const own = newsScene('own', { ai: true });
const server = own.server;
const source = own.get['/api/news-source/'];

test('each stage of the download', () => {
  assert.deepEqual(at('new'), { do: 'download' });
  assert.deepEqual(at('downloading'), { do: 'wait' });
  assert.deepEqual(at('unpacking'), { do: 'wait' });
  assert.equal(at('failed-download').do, 'stuck');
  assert.deepEqual(at('unsupported'), { do: 'stuck', code: 'news_server_unsupported', message: null, next: null });
});

test('after a restart at each point, the next step follows from what is true', () => {
  const before = newsScene('downloaded', { ai: true });
  assert.deepEqual(move(draft({ everyMinutes: 60 }), before.server, before.get['/api/news-source/'], null), { do: 'schedule' });
  assert.deepEqual(move(draft(), before.server, before.get['/api/news-source/'], null), { do: 'switch' });
  assert.deepEqual(at('starting'), { do: 'wait' });
  assert.equal((at('own-stopped') as { code: string }).code, 'stopped');
  assert.deepEqual(move(draft(), server, source, null), { do: 'wait' });
  assert.deepEqual(move(draft(), server, source, loaded([])), { do: 'load', rows: nld });
  assert.deepEqual(move(draft(), server, source, loaded(nld.slice(0, 5))), { do: 'load', rows: nld.slice(5) });
  const paste = draft({ selection: { way: 'myself', sets: [], rows: new Set(nld), addresses: ['https://a.example', 'https://b.example'] }, sent: ['https://a.example'] });
  assert.deepEqual(move(paste, server, source, loaded(nld)), { do: 'addresses', addresses: ['https://b.example'] });
});

test('the first fetch is asked for, watched and done', () => {
  const never = loaded(nld, { lastIngestAt: null }, 'not_fetched');
  assert.deepEqual(move(draft(), server, source, never), { do: 'fetch' });
  const busy = loaded(nld, { lastIngestAt: null, fetching: true }, 'not_fetched');
  assert.deepEqual(move(draft(), server, source, busy), { do: 'wait' });
  assert.deepEqual(move(draft({ asked: true }), server, source, never), { do: 'fetch' }, 'a fetch lost in a restart is asked again');
  for (const state of ['downloading', 'loading']) {
    const waits = loaded(nld, { lastIngestAt: null, model: { ...never.status.model, state } }, 'not_fetched');
    assert.deepEqual(move(draft(), server, source, waits), { do: 'fetch' });
    assert.deepEqual(move(draft({ asked: true }), server, source, waits), { do: 'wait' }, 'asked once, it waits for the model');
  }
  assert.deepEqual(move(draft(), server, source, loaded(nld)), { do: 'done' });
  assert.deepEqual(move(draft({ asked: true }), server, source, loaded(nld, {}, 'failed')), { do: 'done' });
  const model = { ...loaded(nld).status.model, state: 'failed', message: 'cut' };
  assert.deepEqual(move(draft(), server, source, loaded(nld, { model, lastIngestAt: null }, 'not_fetched')), { do: 'stuck', code: 'model', message: 'cut', next: null });
});

test('once the choices are in the server, a return changes nothing in it', () => {
  const kept = draft({ asked: true, loaded: true, everyMinutes: 60 });
  assert.deepEqual(move(kept, server, source, loaded(nld.slice(0, 5))), { do: 'done' });
});

test('an earlier server used again loads nothing, fetches once, and says when it has no publications', () => {
  const again = draft({ again: true, selection: { way: 'myself', sets: [], rows: new Set(), addresses: [] } });
  assert.deepEqual(move(again, server, source, loaded(nld)), { do: 'fetch' });
  assert.deepEqual(move({ ...again, asked: true }, server, source, loaded(nld)), { do: 'done' });
  assert.equal((move(again, server, source, loaded([])) as { code: string }).code, 'no_publications');
});

test('rows of another list are never loaded', () => {
  assert.equal((move(draft({ list: 'older' }), server, source, loaded([])) as { code: string }).code, 'list_changed');
});

test('the choices and the login question are kept in this browser', () => {
  const kept = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } });
  assert.equal(readDraft(), null);
  const d = draft({ selection: { way: 'myself', sets: [], rows: new Set([3, 4]), addresses: ['https://a.example'] } });
  saveDraft(d);
  assert.deepEqual(readDraft(), d);
  kept.set('mera-news-server-setup', '{broken');
  assert.equal(readDraft(), null);
  saveDraft(null);
  assert.equal(loginAsked(), false);
  noteLoginAsked();
  assert.equal(loginAsked(), true);
});

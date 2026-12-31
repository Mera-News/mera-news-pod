// The one conversation the pod holds, under a panel that opens and closes faster than the pod answers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bulkAction } from '../site/components/chat/cards';
import type { ChatView } from '../site/lib/api';
import { closeChat, followChat, keepDraft, lastRequest, openChat, openIn, peek, setDraft, takeView, type ChatRequest } from '../site/lib/chat';

const view = (conversationId: string, busy = false): ChatView => ({ conversationId, openedOn: null, busy, phase: null, terminal: null, canRetry: false, blocked: false, messages: [] });
const shown = () => peek().view?.conversationId ?? null;
/** Holds each open until the test lets it answer. */
function pod() {
  const asked: string[] = [];
  const answer = new Map<string, () => void>();
  return {
    asked,
    answer: async (id: string) => {
      answer.get(id)!();
      await new Promise((r) => setImmediate(r));
    },
    ask: (id: string) => () => {
      asked.push(id);
      return new Promise<ChatView>((done) => answer.set(id, () => done(view(id))));
    },
  };
}
const tick = () => new Promise((r) => setImmediate(r));

test('a slow open never lands on the page opened after it, and the pod opens one at a time', async () => {
  const p = pod();
  const article: ChatRequest = { article: 'a1' };
  const feed: ChatRequest = { page: 'feed' };
  openChat(article);
  const first = openIn(article, p.ask('article'), () => true);
  await tick();
  closeChat();
  openChat(feed);
  const second = openIn(feed, p.ask('feed'), () => true);
  await tick();
  assert.deepEqual(p.asked, ['article'], 'the second waits for the first');
  // The stream still tells of the conversation before.
  takeView(view('article'));
  assert.equal(shown(), null);
  await p.answer('article');
  await first;
  assert.equal(shown(), null, 'the answer for the article is not the Feed\'s');
  await tick();
  await p.answer('feed');
  await second;
  assert.equal(shown(), 'feed');
  takeView(view('feed-2'));
  assert.equal(shown(), 'feed-2', 'from then on the stream is followed');
  closeChat();
});

test('an open whose panel is gone before its turn is never asked, and a refused one does not block the next', async () => {
  const p = pod();
  const request: ChatRequest = { page: 'library' };
  openChat(request);
  await assert.rejects(openIn(request, () => Promise.reject(new Error('refused')), () => true));
  await openIn(request, p.ask('left'), () => false);
  assert.deepEqual(p.asked, []);
  const open = openIn(request, p.ask('library'), () => true);
  await tick();
  await p.answer('library');
  await open;
  assert.equal(shown(), 'library');
  assert.equal(lastRequest(), request);
  closeChat();
});

test('what was typed outlives the panel, and a refused text never takes the place of newer words', () => {
  setDraft('half a thought');
  closeChat();
  openChat({ page: 'feed' });
  assert.equal(peek().draft, 'half a thought');
  keepDraft('refused');
  assert.equal(peek().draft, 'half a thought');
  setDraft('');
  keepDraft('refused');
  assert.equal(peek().draft, 'refused');
  setDraft('');
  closeChat();
});

test('one tap for all the fact cards keeps the day picked on each', () => {
  const plain = { id: 'c1', replaces: null };
  const swap = { id: 'c2', replaces: { id: 'f1', statement: 'Plays chess' } };
  assert.deepEqual(bulkAction('save', plain, 1, { startsAt: '2030-05-02', endsAt: '2030-05-09' }), { card: 'c1', type: 'saveFacts', option: 1, startsAt: '2030-05-02', endsAt: '2030-05-09' });
  assert.deepEqual(bulkAction('keep', swap, 0, undefined), { card: 'c2', type: 'saveFacts', option: 0, keepBoth: true });
  assert.deepEqual(bulkAction('keep', plain, 0, undefined), { card: 'c1', type: 'saveFacts', option: 0 });
  assert.deepEqual(bulkAction('skip', swap, 0, { startsAt: null }), { card: 'c2', type: 'skipFacts' });
});

test('the chat stream holds no connection while its tab is hidden', async (t) => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
  const before = { document: Reflect.get(globalThis, 'document') as unknown, fetch: globalThis.fetch };
  let stop = () => {};
  t.after(() => {
    stop();
    Object.assign(globalThis, before);
  });
  const streams: AbortSignal[] = [];
  Object.assign(globalThis, {
    document: page,
    fetch: (_url: string, init: { signal: AbortSignal }) => {
      streams.push(init.signal);
      const body = new ReadableStream<Uint8Array>({ start: (c) => init.signal.addEventListener('abort', () => c.error(new Error('aborted'))) });
      return Promise.resolve(new Response(body));
    },
  });
  const show = async (visibilityState: 'visible' | 'hidden') => {
    page.visibilityState = visibilityState;
    page.dispatchEvent(new Event('visibilitychange'));
    for (let i = 0; i < 5; i++) await tick();
  };
  const offline: boolean[] = [];
  stop = followChat(assert.fail, (o) => offline.push(o));
  await show('hidden');
  assert.equal(streams.length, 0, 'a tab opened in the background takes no connection');
  await show('visible');
  assert.equal(streams.length, 1);
  await show('hidden');
  assert.ok(streams[0]!.aborted);
  assert.equal(streams.length, 1);
  await show('visible');
  assert.equal(streams.length, 2);
  assert.ok(!offline.includes(true), 'a hidden tab is not offline');
  stop();
  assert.ok(streams[1]!.aborted);
});

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import { test } from 'node:test';
import type { ChatView, PodServices } from 'mera-news-pod/plugin-api';
import { HEARTBEAT_MS, createChat } from '../src/chat';
import { siteLink } from '../src/link';
import { run, type Running } from './helpers';

const view = (over: Partial<ChatView> = {}): ChatView => ({
  conversationId: 'c1',
  openedOn: { kind: 'page', page: 'feed' },
  busy: false,
  phase: null,
  terminal: null,
  canRetry: false,
  blocked: false,
  messages: [],
  ...over,
});

const podError = (code: string) => Object.assign(new Error('for an assistant'), { code, next: 'look at chat.view' });

/** A fake chat that records every call and lets the test drive its watchers. */
function fakeChat(over: Partial<PodServices['chat']> = {}) {
  const calls: [string, ...unknown[]][] = [];
  const listeners = new Set<(v: ChatView) => void>();
  let unsubscribed = 0;
  const chat: PodServices['chat'] = {
    open: async (on) => (calls.push(['open', on]), view({ conversationId: 'opened' })),
    send: async (t) => (calls.push(['send', t]), { accepted: true }),
    stop: () => void calls.push(['stop']),
    retry: () => (calls.push(['retry']), true),
    newChat: async () => (calls.push(['newChat']), view({ conversationId: 'new' })),
    older: async (before) => (calls.push(['older', before]), { messages: [], more: false, cursor: null }),
    act: async (a) => (calls.push(['act', a]), view({ conversationId: 'acted' })),
    view: async () => view(),
    watch: (l) => {
      listeners.add(l);
      return () => {
        if (listeners.delete(l)) unsubscribed++;
      };
    },
    ...over,
  };
  return { chat, calls, listeners, emit: (v: ChatView) => listeners.forEach((l) => l(v)), unsubscribed: () => unsubscribed };
}

async function signedIn(chat: PodServices['chat']) {
  const r = await run({ services: { chat } });
  const code = /#c=(.+)$/.exec(siteLink(r.dataDir))![1];
  const { session } = JSON.parse((await r.session(code)).body);
  const auth = { authorization: `Bearer ${session}` };
  const post = async (p: string, body: unknown, headers: Record<string, string | undefined> = {}) => {
    const res = await r.request({ path: p, method: 'POST', headers: { ...auth, origin: r.origin(), 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: JSON.parse(res.body || 'null') };
  };
  return { r, post, auth };
}

async function using<T>(r: Running, fn: () => Promise<T>) {
  try {
    return await fn();
  } finally {
    await r.stop();
  }
}

const WRITES = ['/api/chat/open/', '/api/chat/send/', '/api/chat/stop/', '/api/chat/retry/', '/api/chat/new/', '/api/chat/older/', '/api/chat/act/'];

test('every chat route needs a session, and a chat write needs JSON', async () => {
  const f = fakeChat();
  const { r, post } = await signedIn(f.chat);
  await using(r, async () => {
    for (const p of ['/api/chat/', '/api/chat/stream/']) assert.equal((await r.request({ path: p })).status, 401, p);
    for (const p of WRITES) {
      assert.equal((await post(p, {}, { authorization: undefined })).status, 401, `${p} without a session`);
      assert.equal((await post(p, {}, { 'content-type': 'text/plain' })).status, 415, `${p} as text`);
    }
    assert.equal((await post('/api/chat/stream/', {})).status, 405);
    assert.deepEqual(f.calls, []);
    assert.equal(f.listeners.size, 0);
  });
});

test('each argument is checked before the pod is asked', async () => {
  const f = fakeChat();
  const { r, post } = await signedIn(f.chat);
  const refused: [string, unknown][] = [
    ['/api/chat/open/', {}],
    ['/api/chat/open/', { page: 'home' }],
    ['/api/chat/open/', { page: 'feed', subject: 'x'.repeat(201) }],
    ['/api/chat/open/', { page: 'feed', subject: '  ' }],
    ['/api/chat/open/', { article: 'a/b' }],
    ['/api/chat/open/', { article: 'a1', follow: false }],
    ['/api/chat/open/', { followStory: true, draft: 'x'.repeat(501) }],
    ['/api/chat/open/', { followStory: 'yes' }],
    ['/api/chat/send/', { text: '' }],
    ['/api/chat/send/', { text: 'x'.repeat(2001) }],
    ['/api/chat/send/', { text: 5 }],
    ['/api/chat/older/', { before: 'x'.repeat(101) }],
    ['/api/chat/act/', { card: 'x'.repeat(201), type: 'skipFacts' }],
    ['/api/chat/act/', { type: 'skipFacts' }],
    ['/api/chat/act/', { card: 'k', type: 'tap' }],
    ['/api/chat/act/', { card: 'k', type: 'skipFacts', extra: 1 }],
    ['/api/chat/act/', { card: 'k', type: 'choice', option: '' }],
    ['/api/chat/act/', { card: 'k', type: 'follow', labels: ['1', '2', '3', '4', '5', '6', '7', '8', '9'] }],
    ['/api/chat/act/', { card: 'k', type: 'factsToStory', option: -1 }],
    ['/api/chat/act/', { card: 'k', type: 'moreStories', labels: [] }],
    ['/api/chat/act/', { card: 'k', type: 'asWritten', option: 0 }],
    ['/api/chat/act/', { card: 'k', type: 'follow', labels: ['x'.repeat(101)] }],
    ['/api/chat/act/', { card: 'k', type: 'follow', labels: [] }],
    ['/api/chat/act/', { card: 'k', type: 'saveFacts', option: -1 }],
    ['/api/chat/act/', { card: 'k', type: 'saveFacts', option: 1.5 }],
    ['/api/chat/act/', { card: 'k', type: 'saveFacts', option: 0, keepBoth: 'yes' }],
    ['/api/chat/act/', { card: 'k', type: 'saveFacts', option: 0, endsAt: 'soon' }],
    ['/api/chat/act/', { card: 'k', type: 'delete', choice: 'maybe' }],
    ['/api/chat/act/', { card: 'k', type: 'proposal', choice: 'apply', option: '1' }],
    ['/api/chat/act/', { card: 'k', type: 'proposal', choice: 'later' }],
  ];
  await using(r, async () => {
    for (const [p, body] of refused) {
      const res = await post(p, body);
      assert.equal(res.status, 400, `${p} ${JSON.stringify(body).slice(0, 80)}`);
      assert.equal(res.body.error, 'bad_input');
      assert.equal(typeof res.body.next, 'string');
    }
    assert.deepEqual(f.calls, []);
  });
});

test('open, send and act reach the pod as given, and every action answers the pod view', async () => {
  const f = fakeChat();
  const { r, post, auth } = await signedIn(f.chat);
  await using(r, async () => {
    assert.deepEqual((await post('/api/chat/open/', { page: 'world', subject: 'Utrecht' })).body, view({ conversationId: 'opened' }));
    await post('/api/chat/open/', { article: 'art-1.x', follow: true, ignored: 1 });
    await post('/api/chat/open/', { followStory: true, draft: 'the bridge' });
    const feedback = { answers: [{ cause: 'config', question: 'Wrong place for me', answer: 'Germany' }], screen: 'Anything else?' };
    await post('/api/chat/open/', { article: 'art-1.x', feedback });
    await post('/api/chat/open/', { page: 'profile', note: 'Is this right?' });
    for (const bad of [{ page: 'profile', note: '' }, { article: 'a', feedback: { ...feedback, more: 1 } }, { article: 'a', feedback: { answers: [{ cause: 'mine', question: 'x' }], screen: 'x' } }]) assert.equal((await post('/api/chat/open/', bad)).status, 400);
    assert.deepEqual((await post('/api/chat/send/', { text: 'Hello Mera' })).body, { accepted: true, view: view() });
    await post('/api/chat/stop/', {});
    await post('/api/chat/retry/', {});
    assert.deepEqual((await post('/api/chat/new/', {})).body, view({ conversationId: 'new' }));
    assert.deepEqual((await post('/api/chat/older/', { before: 'm1' })).body, { messages: [], more: false, cursor: null });
    const acts = [
      { card: 'c:0', type: 'follow', labels: ['One', 'Two'] },
      { card: 'c:1', type: 'saveFacts', option: 0, keepBoth: true },
      { card: 'c:1', type: 'saveFacts', option: 0, startsAt: null, endsAt: '2030-05-01' },
      { card: 'c:2', type: 'proposal', choice: 'apply', option: 1 },
      { card: 'c:3', type: 'dismissFollow' },
      { card: 'c:4', type: 'factsToStory' },
      { card: 'c:4', type: 'factsToStory', option: 1 },
      { card: 'c:5', type: 'followToFact' },
      { card: 'c:6', type: 'moreStories' },
      { card: 'c:7', type: 'allChoices' },
      { card: 'c:8', type: 'asWritten' },
    ];
    for (const a of acts) assert.deepEqual((await post('/api/chat/act/', a)).body, view({ conversationId: 'acted' }));
    const got = await r.request({ path: '/api/chat/', headers: auth });
    assert.deepEqual(JSON.parse(got.body), view());
    assert.deepEqual(f.calls, [
      ['open', { page: 'world', subject: 'Utrecht' }],
      ['open', { article: 'art-1.x', follow: true }],
      ['open', { followStory: true, draft: 'the bridge' }],
      ['open', { article: 'art-1.x', feedback }],
      ['open', { page: 'profile', note: 'Is this right?' }],
      ['send', 'Hello Mera'],
      ['stop'],
      ['retry'],
      ['newChat'],
      ['older', 'm1'],
      ...acts.map((a) => ['act', a]),
    ]);
    assert.ok(!r.logs.some((l) => l.includes('Hello Mera')));
  });
});

test('no AI service and an answered card come back in the page words, with their codes', async () => {
  const f = fakeChat({
    open: async () => Promise.reject(podError('no_ai_service')),
    act: async () => Promise.reject(podError('card_expired')),
  });
  const { r, post } = await signedIn(f.chat);
  await using(r, async () => {
    assert.deepEqual(await post('/api/chat/open/', { page: 'feed' }), {
      status: 400,
      body: { error: 'no_ai_service', message: 'Mera needs an AI service to chat.', next: 'Add an AI service in Settings.' },
    });
    assert.deepEqual(await post('/api/chat/act/', { card: 'c:0', type: 'skipFacts' }), {
      status: 400,
      body: { error: 'card_expired', message: 'This was already answered.', next: 'Look at the chat as it is now.' },
    });
  });
});

test('the stream sends the view and each watched view as JSON lines, beats every 15 s, and lets go when the page closes', async (t) => {
  // The heartbeat interval is recorded so the test can fire it and see it cleared.
  const beats = new Map<unknown, () => void>();
  const realSet = globalThis.setInterval;
  const realClear = globalThis.clearInterval;
  globalThis.setInterval = ((fn: () => void, ms?: number) => {
    const h = realSet(fn, ms);
    if (ms === HEARTBEAT_MS) beats.set(h, fn);
    return h;
  }) as typeof setInterval;
  globalThis.clearInterval = ((h: Parameters<typeof clearInterval>[0]) => {
    beats.delete(h);
    realClear(h);
  }) as typeof clearInterval;
  t.after(() => {
    globalThis.setInterval = realSet;
    globalThis.clearInterval = realClear;
  });

  const f = fakeChat();
  const { r, auth } = await signedIn(f.chat);
  await using(r, async () => {
    let text = '';
    let headers: http.IncomingHttpHeaders = {};
    let status = 0;
    const req = http.request({ host: '127.0.0.1', port: r.port(), path: '/api/chat/stream/', headers: { host: `127.0.0.1:${r.port()}`, ...auth }, setHost: false, agent: false }, (res) => {
      status = res.statusCode ?? 0;
      headers = res.headers;
      res.on('data', (c: Buffer) => (text += c.toString('utf8')));
      res.on('error', () => {});
    });
    req.on('error', () => {});
    req.end();
    const until = async (ok: () => boolean) => {
      for (let i = 0; i < 200 && !ok(); i++) await new Promise((res) => setTimeout(res, 10));
      assert.ok(ok());
    };

    await until(() => text.split('\n').length === 2);
    assert.equal(status, 200);
    assert.equal(headers['content-type'], 'application/x-ndjson');
    assert.equal(headers['cache-control'], 'no-store');
    assert.equal(f.listeners.size, 1);
    f.emit(view({ busy: true, phase: 'thinking' }));
    f.emit(view({ messages: [{ id: 'm1', role: 'assistant', text: 'Hi', cards: [] }] }));
    await until(() => text.split('\n').length === 4);
    assert.equal(beats.size, 1);
    [...beats.values()][0]();
    await until(() => text.endsWith('\n\n'));
    assert.deepEqual(
      text.split('\n').filter(Boolean).map((l) => JSON.parse(l)),
      [view(), view({ busy: true, phase: 'thinking' }), view({ messages: [{ id: 'm1', role: 'assistant', text: 'Hi', cards: [] }] })],
    );

    req.destroy();
    await until(() => f.unsubscribed() === 1);
    assert.equal(f.listeners.size, 0);
    assert.equal(beats.size, 0);
  });
});

test('a refused message answers accepted false with the view it met, and a blocked card has page words', async () => {
  const f = fakeChat({
    send: async () => ({ accepted: false }),
    act: async () => Promise.reject(podError('card_blocked')),
  });
  const { r, post } = await signedIn(f.chat);
  await using(r, async () => {
    assert.deepEqual((await post('/api/chat/send/', { text: 'Hi' })).body, { accepted: false, view: view() });
    const blocked = await post('/api/chat/act/', { card: 'c:0', type: 'skipFacts' });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.body.error, 'card_blocked');
    assert.equal(blocked.body.message, "This can't be done right now.");
  });
});

test('the stream keeps only the latest view while the reader is not draining, and sends it on drain', async () => {
  const f = fakeChat();
  const req = Object.assign(new EventEmitter(), { destroyed: false });
  const wrote: string[] = [];
  const res = Object.assign(new EventEmitter(), {
    writableNeedDrain: false,
    writeHead: () => {},
    write: (s: string) => (wrote.push(s), true),
  });
  const done = createChat({ chat: f.chat } as PodServices).streams['/api/chat/stream/'](req as never, res as never);
  await done;
  assert.equal(wrote.length, 1);
  res.writableNeedDrain = true;
  f.emit(view({ phase: 'a' }));
  f.emit(view({ phase: 'b' }));
  f.emit(view({ phase: 'c' }));
  assert.equal(wrote.length, 1);
  res.writableNeedDrain = false;
  res.emit('drain');
  assert.deepEqual(wrote.slice(1).map((l) => JSON.parse(l).phase), ['c']);
  f.emit(view({ phase: 'd' }));
  assert.equal(JSON.parse(wrote[2]).phase, 'd');
  req.emit('close');
});

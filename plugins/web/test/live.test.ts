import assert from 'node:assert/strict';
import { test } from 'node:test';
import { everyVisible, onAway, onChange } from '../site/lib/live';

const until = async (ok: () => boolean) => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok());
};

test('one stream for every listener, closed with the last one and while the tab is hidden, and a change after each reconnect', async (t) => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const streams: { line(s: string): void; drop(): void; signal: AbortSignal }[] = [];
  const before = { document: Reflect.get(globalThis, 'document') as unknown, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, before));
  Object.assign(globalThis, {
    document: page,
    fetch: (_url: string, init: { signal: AbortSignal }) => {
      let c!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({ start: (x) => void (c = x) });
      init.signal.addEventListener('abort', () => c.error(new Error('aborted')));
      const line = (s: string) => c.enqueue(new TextEncoder().encode(s));
      line('{"changed":0}\n');
      streams.push({ line, drop: () => c.close(), signal: init.signal });
      return Promise.resolve(new Response(body));
    },
  });
  let a = 0;
  let b = 0;
  const stopA = onChange(() => a++);
  const stopB = onChange(() => b++);
  await until(() => a === 1 && b === 1);
  assert.equal(streams.length, 1);

  streams[0]!.line('\n{"chan');
  streams[0]!.line('ged":1}\n');
  await until(() => a === 2 && b === 2);

  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));
  assert.ok(streams[0]!.signal.aborted);
  page.visibilityState = 'visible';
  page.dispatchEvent(new Event('visibilitychange'));
  await until(() => a === 3);
  assert.equal(streams.length, 2);

  streams[1]!.drop();
  await until(() => streams.length === 3 && a === 4);

  stopA();
  assert.ok(!streams[2]!.signal.aborted);
  stopB();
  assert.ok(streams[2]!.signal.aborted);
});

test('a poll waits for the last answer, and stands still while the tab is hidden', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const page = Object.assign(new EventTarget(), { hidden: false });
  const before = Reflect.get(globalThis, 'document') as unknown;
  t.after(() => void Object.assign(globalThis, { document: before }));
  Object.assign(globalThis, { document: page });
  let runs = 0;
  let answer = () => {};
  const stop = everyVisible(1000, () => (runs++, new Promise<void>((done) => (answer = done))));
  const tick = async (ms: number) => {
    t.mock.timers.tick(ms);
    await new Promise((r) => setImmediate(r));
  };
  await tick(1000);
  await tick(1000);
  await tick(1000);
  assert.equal(runs, 1, 'no second question before the first answer');
  answer();
  await tick(0);
  await tick(1000);
  assert.equal(runs, 2);
  answer();
  page.hidden = true;
  await tick(2000);
  assert.equal(runs, 2);
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(runs, 3);
  stop();
  answer();
  await tick(1000);
  page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(runs, 3);
});

test('a pod that stays away is said after the third try, and no more once it answers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const before = { document: Reflect.get(globalThis, 'document') as unknown, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, before));
  let up = false;
  let tries = 0;
  Object.assign(globalThis, {
    document: page,
    fetch: (_url: string, init: { signal: AbortSignal }) => {
      tries++;
      if (!up) return Promise.reject(new Error('refused'));
      const body = new ReadableStream<Uint8Array>({
        start: (c) => {
          c.enqueue(new TextEncoder().encode('{"changed":0}\n'));
          init.signal.addEventListener('abort', () => c.error(new Error('aborted')));
        },
      });
      return Promise.resolve(new Response(body));
    },
  });
  const said: boolean[] = [];
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  };
  const offAway = onAway((away) => said.push(away));
  const stop = onChange(() => {});
  await settle();
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(said, [], 'two tries that fail are not said');
  t.mock.timers.tick(2000);
  await settle();
  assert.equal(tries, 3);
  assert.deepEqual(said, [true]);
  up = true;
  t.mock.timers.tick(4000);
  await settle();
  assert.deepEqual(said, [true, false]);
  stop();
  offAway();
});

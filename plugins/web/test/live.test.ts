import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onChange } from '../site/lib/live';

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

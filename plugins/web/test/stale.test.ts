// A tab left open while Mera News is updated: it loads the new site by itself, and not while that would lose something.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as Chat from '../site/lib/chat';
import { watchVersion } from '../site/lib/stale';

function tab(t: { mock: { timers: { enable(o: { apis: 'setInterval'[] }): void; tick(ms: number): void } } }) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let open = false;
  let saving = false;
  let reloads = 0;
  const page = Object.assign(new EventTarget(), { querySelector: (_: string) => (open ? {} : null) });
  const watch = watchVersion({ page: page as unknown as Document, reload: () => void reloads++, saving: () => saving });
  const type = (field: { type?: string; value: string; isConnected: boolean }) => {
    const e = new Event('input');
    Object.defineProperty(e, 'target', { value: field });
    page.dispatchEvent(e);
    return field;
  };
  return { watch, type, reloads: () => reloads, open: (v: boolean) => void (open = v), saving: (v: boolean) => void (saving = v), later: () => t.mock.timers.tick(2000) };
}

test('another version than the one this tab started with loads the page again, once; an unknown version says nothing', (t) => {
  const p = tab(t);
  for (const v of [null, '1.0.0', '1.0.0', null]) p.watch.saw(v);
  p.later();
  assert.equal(p.reloads(), 0);
  p.watch.saw('1.1.0');
  assert.equal(p.reloads(), 1);
  p.later();
  p.later();
  assert.equal(p.reloads(), 1, 'one load, never a loop');
});

test('the load waits while something typed, an open dialog, a save or a setup step would be lost', (t) => {
  const p = tab(t);
  p.watch.saw('1.0.0');
  const box = p.type({ type: 'textarea', value: 'half a sentence', isConnected: true });
  p.watch.saw('1.1.0');
  p.later();
  assert.equal(p.reloads(), 0, 'typed text');
  box.value = '  ';
  p.open(true);
  p.later();
  assert.equal(p.reloads(), 0, 'an open dialog');
  p.open(false);
  p.saving(true);
  p.later();
  assert.equal(p.reloads(), 0, 'a save that runs');
  p.saving(false);
  p.later();
  assert.equal(p.reloads(), 1, 'free, so it loads by itself');
});

test('a ticked box, and a typed field that is gone, hold nothing back', (t) => {
  const p = tab(t);
  p.watch.saw('1.0.0');
  p.type({ type: 'checkbox', value: 'on', isConnected: true });
  p.type({ type: 'text', value: 'left behind', isConnected: false });
  p.watch.saw('1.1.0');
  assert.equal(p.reloads(), 1);
});

test('what is typed in the chat box comes back after a page load', () => {
  const kept = new Map([['mera-chat-draft', 'not sent yet']]);
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  Object.assign(globalThis, { sessionStorage: storage });
  // Required here, so it loads after the storage is there.
  const chat = require('../site/lib/chat') as typeof Chat;
  assert.equal(chat.peek().draft, 'not sent yet');
  chat.setDraft('more');
  assert.equal(kept.get('mera-chat-draft'), 'more');
  chat.setDraft('');
  assert.equal(kept.has('mera-chat-draft'), false);
});

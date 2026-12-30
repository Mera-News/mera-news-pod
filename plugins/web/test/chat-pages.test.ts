// What the chat is opened on for each address, and what each page offers there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatAt, chatFor, chatPage } from '../site/lib/chat-pages';

const at = (url: string) => {
  const u = new URL(url, 'http://x');
  return chatAt(u.pathname, (k) => u.searchParams.get(k));
};

test('each address opens its own chat, the article in the reader first', () => {
  assert.deepEqual(
    [
      '/', '/?article=a1', '/settings/?page=ai&article=a1', '/?page=profile', '/?page=profile&fact=f1&tab=topics', '/?page=profile&view=changes',
      '/?page=profile&view=publications', '/explore/?name=Lantern&country=GBR', '/stories/?story=s1', '/explore/', '/search/', '/library/?page=inbox', '/settings/?page=display',
    ].map(at),
    [
      { page: 'feed' }, { article: 'a1' }, { article: 'a1' }, { page: 'facts' }, { page: 'interest', subject: 'f1' }, { page: 'facts' },
      { page: 'sources' }, { page: 'world' }, { page: 'stories' }, { page: 'world' }, { page: 'world' }, { page: 'library' }, { page: 'settings' },
    ],
  );
});

test('starters fill the box; only a picked article and a plain one differ in what they send', () => {
  const fills = (open: Parameters<typeof chatFor>[0], extra = {}) => chatFor(open, extra).starters.map((s) => s.fill ?? `send: ${s.send}`);
  assert.deepEqual(fills({ page: 'feed' }), ['I want more news about', 'Add where I live', 'Keep me updated on ']);
  assert.deepEqual(fills({ page: 'interest', subject: 'f1' }, { statement: 'Plays chess' }), ['Change my fact "Plays chess" to ', 'Remove my fact "Plays chess"']);
  assert.deepEqual(fills({ page: 'stories' }), ['Follow a story', 'I want to keep up with a story']);
  assert.deepEqual(fills({ page: 'library' }), ['I like to read about']);
  assert.deepEqual(fills({ page: 'settings' }), ['What can you do?', 'How does Mera handle my data?']);
  assert.deepEqual(chatFor({ article: 'a1' }, { pick: true }).starters.map((s) => s.label), ['Why did I receive this suggestion?', "I don't want this suggestion"]);
  assert.deepEqual(chatFor({ article: 'a1' }).starters.map((s) => s.label), ['I want more like this', "I don't want this suggestion"]);
  assert.ok(chatFor({ article: 'a1' }).starters.every((s) => s.send && !s.fill));
});

test('the welcome stands on the Feed and the profile, and the notice on article and story chats', () => {
  const marks = (open: Parameters<typeof chatFor>[0]) => [chatFor(open).welcome, chatFor(open).notice];
  assert.deepEqual(marks({ page: 'feed' }), [true, false]);
  assert.deepEqual(marks({ page: 'facts' }), [true, false]);
  assert.deepEqual(marks({ page: 'world' }), [false, false]);
  assert.deepEqual(marks({ page: 'stories' }), [false, true]);
  assert.deepEqual(marks({ article: 'a1' }), [false, true]);
  assert.deepEqual(marks({ followStory: true }), [false, true]);
});

test('the sentence copied for an AI app, by page', () => {
  const copy = (url: string, statement?: string) => {
    const u = new URL(url, 'http://x');
    return chatPage(u.pathname, (k) => u.searchParams.get(k), { statement }).copy;
  };
  assert.equal(copy('/'), 'In Mera News, I want more news about ');
  assert.equal(copy('/?page=profile'), 'In Mera News, change my facts');
  assert.equal(copy('/?page=profile&fact=f1', 'Plays chess'), 'In Mera News, change my fact "Plays chess" to ');
  assert.equal(copy('/stories/'), 'In Mera News, keep me updated on ');
  assert.equal(copy('/explore/'), 'In Mera News, a place I care about is ');
  for (const url of ['/library/', '/settings/', '/?article=a1']) assert.equal(copy(url), 'What did Mera News pick for me today?');
});

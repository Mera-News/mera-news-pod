import assert from 'node:assert/strict';
import { test } from 'node:test';
import { oldAddress } from '../site/components/old-address';
import { nextUrl, remember, tabHref, tabOf } from '../site/lib/address';

test('the same page keeps the keys that are not named; null deletes one', () => {
  assert.equal(nextUrl('/', 'page=profile&fact=a', { tab: 'topics' }), '/?page=profile&fact=a&tab=topics');
  assert.equal(nextUrl('/', 'page=profile&fact=a', { fact: null }), '/?page=profile');
  assert.equal(nextUrl('/stories/', '?story=1', { story: null }), '/stories/');
  assert.equal(nextUrl('/stories', 'story=1', { article: 'b' }, '/stories'), '/stories/?story=1&article=b');
});

test('another tab drops every key that is not in the patch', () => {
  assert.equal(nextUrl('/', 'page=profile&fact=a', {}, '/stories/'), '/stories/');
  assert.equal(nextUrl('/', 'page=profile&fact=a', { add: '1' }, '/stories/'), '/stories/?add=1');
});

test('a tab opens where it was left, and Search belongs to Explore', () => {
  assert.deepEqual(['/', '/stories', '/explore/?side=places', '/search/', '/library/', '/settings/?page=ai', '/start/'].map(tabOf), ['feed', 'stories', 'world', 'world', 'library', 'you', null]);
  assert.equal(tabHref('stories'), '/stories/');
  remember('/stories/?story=1');
  remember('/start/');
  remember('/search/');
  assert.deepEqual([tabHref('stories'), tabHref('world'), tabHref('feed')], ['/stories/?story=1', '/search/', '/']);
});

test('an old address goes to its new place and keeps the open article', () => {
  const cases: [string, string, string, string | null][] = [
    ['/world/', '', '', '/explore/'],
    ['/world/', '?q=a+private+search', '', '/search/'],
    ['/following', '?id=X', '', '/stories/?story=X'],
    ['/following/', '', '', '/stories/'],
    ['/you/', '?article=9', '', '/?page=profile&article=9'],
    ['/sources/', '', '', '/settings/?page=server'],
    ['/publication/', '?name=The+Paper&c=NLD', '', '/explore/?name=The+Paper&country=NLD'],
    ['/settings/', '', '#ai', '/settings/?page=ai'],
    ['/settings/', '', '#news-source', '/settings/?page=source'],
    ['/settings/', '', '#agent', '/settings/?page=apps'],
    ['/settings/', '', '#source', '/settings/?page=source'],
    ['/settings/', '', '#digest', '/settings/?page=apps'],
    ['/settings/', '', '#appearance', '/settings/?page=display'],
    ['/settings/', '', '#update', '/settings/?page=update'],
    ['/settings/', '', '#login', '/settings/?page=startup'],
    ['/settings/', '', '#keep-running', '/settings/?page=startup'],
    ['/settings/', '', '#remove', '/settings/?page=remove'],
    ['/settings/', '?page=ai', '', null],
    ['/', '?article=9', '', null],
  ];
  for (const [path, search, hash, want] of cases) assert.equal(oldAddress(path, search, hash), want, path + search + hash);
});

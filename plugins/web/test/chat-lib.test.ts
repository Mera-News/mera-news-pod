import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatOpenFor, pageKeyFor } from '../site/lib/mera-pages';
import { parseLine, splitLines } from '../site/lib/ndjson';

test('the Mera button names the page, or the article the address names', () => {
  assert.equal(pageKeyFor('/'), 'feed');
  assert.equal(pageKeyFor('/world/'), 'world');
  assert.equal(pageKeyFor('/following/'), 'stories');
  assert.equal(pageKeyFor('/you/'), 'profile');
  assert.equal(pageKeyFor('/sources/'), 'sources');
  assert.equal(pageKeyFor('/settings/ai/'), 'settings');
  assert.deepEqual(chatOpenFor('/world/', '?article=a1'), { article: 'a1' });
  assert.deepEqual(chatOpenFor('/you/', ''), { page: 'profile' });
});

test('the NDJSON reader keeps a cut-off line, drops heartbeats and bad lines', () => {
  assert.deepEqual(splitLines('{"a":1}\n\n{"b"'), { lines: ['{"a":1}'], rest: '{"b"' });
  assert.deepEqual(splitLines('{"b":2}\n'), { lines: ['{"b":2}'], rest: '' });
  assert.equal(parseLine('{oops'), null);
  assert.deepEqual(parseLine('{"x":1}'), { x: 1 });
});

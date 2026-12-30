import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLine, splitLines } from '../site/lib/ndjson';

test('the NDJSON reader keeps a cut-off line, drops heartbeats and bad lines', () => {
  assert.deepEqual(splitLines('{"a":1}\n\n{"b"'), { lines: ['{"a":1}'], rest: '{"b"' });
  assert.deepEqual(splitLines('{"b":2}\n'), { lines: ['{"b":2}'], rest: '' });
  assert.equal(parseLine('{oops'), null);
  assert.deepEqual(parseLine('{"x":1}'), { x: 1 });
});

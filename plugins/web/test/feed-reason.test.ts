import assert from 'node:assert/strict';
import { test } from 'node:test';
import { feedReason } from '../site/lib/feed-reason';

const again = ' The next fetch tries again.';

test('each reason of the news server is one sentence', () => {
  for (const [reason, sentence] of [
    ['HTTP 404.', 'Its address was not found (404).'],
    ['HTTP 410.', 'Its address was not found (410).'],
    ['HTTP 403.', 'Its website refused (403).'],
    ['HTTP 429.', 'Its website refused (429).'],
    ['HTTP 500.', 'Its website had an error (500).'],
    ['The feed did not answer within 10 seconds.', 'Its website did not answer.'],
    ['getaddrinfo ENOTFOUND nld-1.example', 'Its website did not answer.'],
    ['connect ECONNREFUSED 1.2.3.4:443', 'Its website did not answer.'],
    ['something else', 'It could not be fetched.'],
  ] as const) assert.equal(feedReason('failed', reason, true), sentence + again, reason);
  assert.equal(feedReason('failed', 'HTTP 404.', false), 'Its address was not found (404).');
  assert.equal(feedReason('failed', null, false), 'It could not be fetched.');
});

test('a publication that lists nothing or is private does not promise another try', () => {
  for (const reason of ['Not an RSS or Atom feed: Unexpected close tag', 'The feed has no items.']) {
    assert.equal(feedReason('failed', reason, true), 'It has no list of articles Mera News can read.');
  }
  assert.equal(feedReason('refused', 'Mera News does not fetch 10.0.0.1', true), 'This address is on a private network, so it is not fetched.');
});

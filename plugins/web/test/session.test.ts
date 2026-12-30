import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replyOf } from '../site/components/session';

const answer = (status: number, body: string) => replyOf(new Response(body, { status }));

test('an answer of null is an answer, and a refusal keeps the pod\'s code and words', async () => {
  assert.equal(await answer(200, 'null'), null);
  assert.deepEqual(await answer(200, '{"items":[]}'), { items: [] });
  await assert.rejects(answer(400, '{"error":"unknown_article","message":"This story is gone.","next":"Go back."}'), { code: 'unknown_article', message: 'This story is gone.', next: 'Go back.' });
  for (const [status, body] of [[200, ''], [500, '{"error":"failed"}'], [503, '']] as const) await assert.rejects(answer(status, body), { code: undefined, message: 'Mera News could not answer.' });
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PodServices } from 'mera-news-pod/plugin-api';
import { siteLink } from '../src/link';
import { run } from './helpers';

const podError = (code: string) => Object.assign(new Error('Mentions SECRET TYPED'), { code, next: 'try again' });

function fake() {
  const calls: unknown[][] = [];
  const rec = (name: string) => async (...args: unknown[]) => {
    calls.push([name, ...args]);
    if (args[0] === 'gone') throw podError('unknown_fact');
    return { ok: name };
  };
  const onboarding = {
    news: rec('news'),
    topics: rec('topics'),
    removeTopic: rec('removeTopic'),
    undoRemoveTopic: rec('undoRemoveTopic'),
    moreTopics: rec('moreTopics'),
    retryTopics: rec('retryTopics'),
  } as unknown as PodServices['onboarding'];
  return { onboarding, calls };
}

async function signedIn() {
  const { onboarding, calls } = fake();
  const r = await run({ services: { onboarding } as Partial<PodServices> });
  const code = /#c=(.+)$/.exec(siteLink(r.dataDir))![1];
  const { session } = JSON.parse((await r.session(code)).body);
  const call = async (path: string, body?: unknown) => {
    const res = await r.request({
      path,
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${session}`, ...(body === undefined ? {} : { origin: r.origin(), 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: JSON.parse(res.body || 'null') };
  };
  return { r, call, calls };
}

test('each onboarding route calls the right method with checked arguments', async () => {
  const { r, call, calls } = await signedIn();
  try {
    const cases: [string, unknown, unknown[]][] = [
      ['/api/onboarding/news/', undefined, ['news']],
      ['/api/onboarding/topics/?fact=f1', undefined, ['topics', 'f1']],
      ['/api/onboarding/topics/remove/', { topicId: 't1' }, ['removeTopic', 't1']],
      ['/api/onboarding/topics/undo/', { topicId: 't1' }, ['undoRemoveTopic', 't1']],
      // Skill ids are paths, as the card's `topSkillId` gives them.
      ['/api/onboarding/topics/more/', { factId: 'f1', skillId: 'facts/residence' }, ['moreTopics', 'f1', 'facts/residence']],
      ['/api/onboarding/topics/retry/', { factId: 'f1' }, ['retryTopics', 'f1', undefined]],
      ['/api/onboarding/topics/retry/', { factId: 'f1', skillId: 'topics/residence' }, ['retryTopics', 'f1', 'topics/residence']],
    ];
    for (const [path, body, expected] of cases) {
      calls.length = 0;
      const res = await call(path, body);
      assert.equal(res.status, 200, path);
      assert.deepEqual(calls, [expected], path);
    }
  } finally {
    await r.stop();
  }
});

test('bad onboarding input answers 400 and asks the pod nothing', async () => {
  const { r, call, calls } = await signedIn();
  try {
    for (const g of ['/api/onboarding/topics/', '/api/onboarding/topics/?fact=a/b']) assert.deepEqual([(await call(g)).status, g], [400, g]);
    const posts: [string, unknown][] = [
      ['/api/onboarding/topics/remove/', {}],
      ['/api/onboarding/topics/more/', { factId: 'f1', skillId: '../x y' }],
    ];
    for (const [p, b] of posts) assert.deepEqual([(await call(p, b)).status, p, JSON.stringify(b)], [400, p, JSON.stringify(b)]);
    assert.deepEqual(calls, []);
  } finally {
    await r.stop();
  }
});

test('a pod error reaches the page in the page words, and nothing it said is logged', async () => {
  const { r, call } = await signedIn();
  try {
    const known = await call('/api/onboarding/topics/?fact=gone');
    assert.deepEqual([known.status, known.body.error, known.body.message], [400, 'unknown_fact', 'This fact is no longer saved.']);
    assert.doesNotMatch(r.logs.join('\n'), /SECRET|TYPED/);
  } finally {
    await r.stop();
  }
});

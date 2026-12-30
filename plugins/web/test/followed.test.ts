import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FollowedArticle, FollowedStoryView, PodServices, StoryPage } from 'mera-news-pod/plugin-api';
import { siteLink } from '../src/link';
import { run } from './helpers';

const article = (id: string, over: Partial<FollowedArticle> = {}): FollowedArticle => ({
  id,
  title: `Kop ${id}`,
  titleEn: `Headline ${id}`,
  lang: 'nl',
  publisher: 'Het Parool',
  country: 'NLD',
  url: `https://news.example/${id}`,
  image: null,
  publishedAt: '2026-01-02T03:04:05.000Z',
  ...over,
});
const STORY: FollowedStoryView = {
  id: 'ts1',
  title: 'Amsterdam housing plans',
  titleIsAi: true,
  newCount: 2,
  articles: 5,
  latest: article('a1', { image: 'https://img.example/a1.jpg' }),
  updatedAt: '2026-01-02T03:04:05.000Z',
  followedAt: '2026-01-01T00:00:00.000Z',
  status: 'active',
  keepFor: '1w',
  gaps: [],
};

const podError = (code: string) => Object.assign(new Error('The person follows no story with that id.'), { code, next: 'call followed.list for the stories followed now' });

const PAGE: StoryPage = {
  story: STORY,
  grows: true,
  entries: [],
  articles: 0,
};

function fake() {
  const calls: { op: string; args: unknown[] }[] = [];
  const note = (op: string, ...args: unknown[]) => void calls.push({ op, args });
  const known = (id: string) => {
    if (id !== 'ts1') throw podError('unknown_story');
  };
  const followed: PodServices['followed'] = {
    list: async () => (note('list'), { stories: [STORY] }),
    get: async () => Promise.reject(new Error('the website reads the whole story')),
    page: async (id) => (note('page', id), known(id), PAGE),
    seen: async (id) => (note('seen', id), { ok: true }),
    follow: async (input) => (note('follow', input), { id: 'ts2', state: 'followed', hint: 'Following this story. It grows each time Mera News reads the news.' }),
    unfollow: async (id) => (note('unfollow', id), known(id), { removed: true }),
    removeArticle: async (id, articleId) => (note('remove', id, articleId), { removed: true }),
    setKeepFor: async (id, keepFor) => (note('keep', id, keepFor), { keepFor }),
    ideas: async () => (note('ideas'), { rows: [{ label: 'Night trains', search: 'night trains Europe' }] }),
    trending: async () => (note('trending'), { rows: [], settled: true }),
  };
  const onboarding: Partial<PodServices['onboarding']> = {
    completeFollow: async (typed, o) => (note('options', typed, ...(o?.headline ? ['headline'] : [])), { options: [{ label: typed, search: typed, own: true }] }),
  };
  return { followed, onboarding, calls };
}

async function signedIn({ followed, onboarding }: ReturnType<typeof fake>) {
  const r = await run({ services: { followed, onboarding } as Partial<PodServices> });
  const code = /#c=(.+)$/.exec(siteLink(r.dataDir))![1];
  const { session } = JSON.parse((await r.session(code)).body);
  const call = async (path: string, body?: unknown) => {
    const res = await r.request({
      path,
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${session}`, ...(body === undefined ? {} : { origin: r.origin(), 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: res.status, body: JSON.parse(res.body || 'null'), headers: res.headers };
  };
  return { r, call };
}

test('the list, one whole story and what to follow answer as the pod does, and reading marks nothing', async () => {
  const pod = fake();
  const { r, call } = await signedIn(pod);
  try {
    assert.deepEqual((await call('/api/followed/')).body, { stories: [STORY] });
    const story = await call('/api/followed/story/?id=ts1');
    assert.deepEqual([story.status, story.body], [200, PAGE]);
    assert.deepEqual((await call('/api/followed/ideas/')).body, { rows: [{ label: 'Night trains', search: 'night trains Europe' }] });
    assert.deepEqual((await call('/api/followed/trending/')).body, { rows: [], settled: true });
    assert.deepEqual(pod.calls.map((c) => c.op), ['list', 'page', 'ideas', 'trending']);

    for (const bad of ['/api/followed/story/', '/api/followed/story/?id=a/b']) assert.equal((await call(bad)).status, 400, bad);
    assert.equal(pod.calls.filter((c) => c.op === 'page').length, 1, 'a bad argument asks the pod nothing');
    const gone = await call('/api/followed/story/?id=ts9');
    assert.deepEqual([gone.status, gone.body], [400, { error: 'unknown_story', message: 'You no longer follow this story.', next: 'Go back to the stories you follow.' }]);
  } finally {
    await r.stop();
  }
});

test('every write checks every field before the pod is asked', async () => {
  const pod = fake();
  const { r, call } = await signedIn(pod);
  const refused = async (path: string, bodies: unknown[]) => {
    for (const bad of bodies) {
      const res = await call(path, bad);
      assert.deepEqual([res.status, res.body.error], [400, 'bad_input'], `${path} ${JSON.stringify(bad)}`);
    }
  };
  try {
    const ok = await call('/api/followed/follow/', { text: '  Amsterdam   housing ', label: 'Housing', fromArticleId: 'a1' });
    assert.deepEqual([ok.status, ok.body], [200, { id: 'ts2', state: 'followed', hint: 'Following this story. It grows each time Mera News reads the news.' }]);
    assert.equal((await call('/api/followed/follow/', { text: 'x'.repeat(80) })).status, 200, '80 characters is allowed');
    await refused('/api/followed/follow/', [{}, { text: '' }, { text: '   ' }, { text: 'x'.repeat(81) }, { text: 42 }, { text: 'ok', label: '' }, { text: 'ok', label: 'x'.repeat(81) }, { text: 'ok', fromArticleId: 'a/b' }, { fromArticleId: 'a1' }, 'not json']);

    assert.deepEqual((await call('/api/followed/unfollow/', { id: 'ts1' })).body, { removed: true });
    assert.equal((await call('/api/followed/unfollow/', { id: 'ts9' })).body.error, 'unknown_story');
    await refused('/api/followed/unfollow/', [{ id: 7 }]);

    assert.deepEqual((await call('/api/followed/remove/', { id: 'ts1', articleId: 'a2' })).body, { removed: true });
    await refused('/api/followed/remove/', [{ id: 'ts1' }, { articleId: 'a2' }, { id: 'ts1', articleId: '../x' }]);

    assert.deepEqual((await call('/api/followed/keep/', { id: 'ts1', keepFor: '1m' })).body, { keepFor: '1m' });
    await refused('/api/followed/keep/', [{ id: 'ts1' }, { id: 'ts1', keepFor: '3d' }, { keepFor: '1w' }]);
    assert.deepEqual((await call('/api/followed/seen/', { id: 'ts1' })).body, { ok: true });
    assert.equal((await call('/api/followed/seen/', {})).status, 200, 'the Stories page was opened');
    await refused('/api/followed/seen/', [{ id: '' }, { id: 7 }]);

    assert.deepEqual((await call('/api/followed/options/', { text: '  harbour   bridge ' })).body, { options: [{ label: 'harbour bridge', search: 'harbour bridge', own: true }] });
    await refused('/api/followed/options/', [{}, { text: '' }, { text: 'x'.repeat(81) }]);
    assert.equal((await call('/api/followed/options/', { text: 'x'.repeat(200), headline: true })).status, 200, 'the headline of an article is not cut');

    assert.deepEqual(
      pod.calls.map((c) => [c.op, ...c.args]),
      [
        ['follow', { text: 'Amsterdam housing', label: 'Housing', fromArticleId: 'a1' }],
        ['follow', { text: 'x'.repeat(80) }],
        ['unfollow', 'ts1'],
        ['unfollow', 'ts9'],
        ['remove', 'ts1', 'a2'],
        ['keep', 'ts1', '1m'],
        ['seen', 'ts1'],
        ['seen', undefined],
        ['options', 'harbour bridge'],
        ['options', 'x'.repeat(200), 'headline'],
      ],
    );
  } finally {
    await r.stop();
  }
});

test('followed stories need a session, refuse a wrong method', async () => {
  const pod = fake();
  const { r, call } = await signedIn(pod);
  try {
    assert.equal((await r.request({ path: '/api/followed/' })).status, 401);
    assert.equal((await r.request({ path: '/api/followed/unfollow/', method: 'POST', headers: { origin: r.origin(), 'content-type': 'application/json' }, body: '{"id":"ts1"}' })).status, 401);
    assert.equal((await call('/api/followed/follow/')).status, 405, 'follow is a POST');
    assert.equal((await call('/api/followed/options/')).status, 405, 'typed words are never in an address');
    assert.equal((await call('/api/followed/', {})).status, 405, 'the list is a GET');
    assert.equal(pod.calls.length, 0);
  } finally {
    await r.stop();
  }
});

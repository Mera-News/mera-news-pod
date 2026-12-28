import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PodServices } from 'mera-news-pod/plugin-api';
import { siteLink } from '../src/link';
import { run } from './helpers';

type Body = { operationName: string; query: string; variables: Record<string, any> };

const profile = { newsPublisherId: 'pub1', name: 'Paper', displayName: 'The Paper', countryCode: 'NLD', languages: ['nl'], homepageUrl: 'https://paper.example', subscriptionUri: 'javascript:x' };
const article = (id: string) => ({ _id: id, title: `T ${id}`, title_en: `T ${id}`, article_url: `https://paper.example/${id}`, pubDate: '2026-01-02T03:04:05.000Z', original_language_code: 'en', publicationSource: { publication_name: 'Paper' } });

test('publication page: profile by name and country, articles newest first by publisher id, unknown publication, bad ids', async () => {
  const calls: Body[] = [];
  const news = {
    graphql: async (b: unknown) => {
      calls.push(b as Body);
      const { operationName: op, variables: v } = b as Body;
      if (op === 'PublicationProfile') return { data: { publicationProfile: v.name === 'Paper' ? profile : null } };
      return { data: { articlesForPublisher: { articles: [article('a')], pageInfo: { endCursor: 'e', hasNextPage: true } } } };
    },
  } as PodServices['news'];
  const r = await run({ services: { news } });
  try {
    const code = /#c=(.+)$/.exec(siteLink(r.dataDir))![1];
    const { session } = JSON.parse((await r.session(code)).body);
    const get = async (path: string) => {
      const res = await r.request({ path, headers: { authorization: `Bearer ${session}` } });
      return { status: res.status, body: JSON.parse(res.body || 'null') };
    };
    const p = await get('/api/publication/?name=Paper&c=NL');
    assert.equal(p.status, 200);
    assert.deepEqual(p.body.profile, { ...profile, subscriptionUri: null });
    assert.deepEqual(calls[0].variables, { name: 'Paper', countryCode: 'NL' });

    const none = await get('/api/publication/?name=Nobody');
    assert.equal(none.status, 400);
    assert.equal(none.body.error, 'unknown_publication');
    assert.equal(none.body.message, 'This publication is not in the news Mera News reads.');
    assert.equal(none.body.next, 'Go back to your news.');

    const page = await get('/api/publication/articles/?id=pub1&after=cur');
    assert.equal(page.status, 200);
    assert.deepEqual([page.body.endCursor, page.body.hasNextPage, page.body.articles.map((s: any) => s.id)], ['e', true, ['a']]);
    assert.deepEqual(calls.at(-1)!.variables, { newsPublisherId: 'pub1', first: 30, after: 'cur', order: 'NEWEST' });
    assert.equal(calls.at(-1)!.operationName, 'GetArticlesForPublisher');

    const before = calls.length;
    for (const bad of ['/api/publication/articles/?id=a%20b', '/api/publication/articles/', '/api/publication/', '/api/publication/?name=x&c=nl', `/api/publication/?name=${'x'.repeat(201)}`]) {
      assert.equal((await get(bad)).status, 400, bad);
    }
    assert.equal(calls.length, before, 'nothing is asked for a bad address');
  } finally {
    await r.stop();
  }
});

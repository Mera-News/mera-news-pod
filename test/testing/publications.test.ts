import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { defaultSchemaPath, startFakeDataServer, type FakeDataServer } from '../../src/testing/index';

const articles = [
  { _id: 'n1', title: 'N1', country_code: 'NL', publication_name: 'Alpha Daily', language_code: 'nl' },
  { _id: 'n2', title: 'N2', country_code: 'NL', publication_name: 'Alpha Daily', language_code: 'nl' },
  { _id: 'n3', title: 'N3', country_code: 'NL', publication_name: 'Alpha Daily', language_code: 'nl' },
  { _id: 'u1', title: 'U1', country_code: 'US', publication_name: 'Gamma Wire' },
  { _id: 'u2', title: 'U2', country_code: 'US', publication_name: 'Beta Post' },
];

describe('fake data server publications', () => {
  let data: FakeDataServer;
  before(async () => {
    data = await startFakeDataServer({ schemaPath: defaultSchemaPath(), articles, topics: {} });
  });
  after(() => data.close());

  const ask = async (q: string, variables?: unknown) => {
    const res = await fetch(data.graphqlUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: q, variables }) });
    const body = (await res.json()) as { data?: any; errors?: unknown };
    assert.equal(body.errors, undefined, JSON.stringify(body.errors));
    return body.data;
  };

  const PAGE = 'query($id: ID!, $first: Int, $after: String, $order: PublisherArticleOrder){ articlesForPublisher(newsPublisherId: $id, first: $first, after: $after, order: $order){ articles { _id } itemCursors pageInfo { endCursor hasNextPage pageSize } } }';

  it('pages a publisher newest first with opaque cursors and filters by publisher', async () => {
    const id = 'publisher-alpha-daily';
    const one = (await ask(PAGE, { id, first: 2, order: 'NEWEST' })).articlesForPublisher;
    assert.equal(one.articles.length, 2);
    assert.equal(one.itemCursors.length, 2);
    assert.equal(one.pageInfo.hasNextPage, true);
    const two = (await ask(PAGE, { id, first: 2, after: one.pageInfo.endCursor, order: 'NEWEST' })).articlesForPublisher;
    assert.deepEqual(two.articles.map((a: any) => a._id), ['n3']);
    assert.equal(two.pageInfo.hasNextPage, false);
    const top = (await ask(PAGE, { id })).articlesForPublisher;
    assert.deepEqual(top.articles.map((a: any) => a._id).sort(), ['n1', 'n2', 'n3']);
    assert.deepEqual((await ask(PAGE, { id: 'publisher-nobody' })).articlesForPublisher.articles, []);
  });

  it('lists publishers by country and pages them', async () => {
    const Q = 'query($c: String, $first: Int, $after: String){ newsPublishers(countryCode: $c, first: $first, after: $after){ newsPublishers { _id name country_code is_active createdAt updatedAt publicationSources { _id } } pageInfo { endCursor hasNextPage } } }';
    const us = (await ask(Q, { c: 'US' })).newsPublishers.newsPublishers;
    assert.deepEqual(us.map((p: any) => p.name).sort(), ['Beta Post', 'Gamma Wire']);
    // The server lists publishers by name.
    assert.deepEqual((await ask(Q, {})).newsPublishers.newsPublishers.map((p: any) => p.name), ['Alpha Daily', 'Beta Post', 'Gamma Wire']);
    const all = (await ask(Q, { first: 2 })).newsPublishers;
    assert.equal(all.newsPublishers.length, 2);
    assert.equal(all.pageInfo.hasNextPage, true);
    const rest = (await ask(Q, { first: 2, after: all.pageInfo.endCursor })).newsPublishers;
    assert.equal(rest.newsPublishers.length, 1);
    assert.equal(rest.pageInfo.hasNextPage, false);
  });

  it('answers a publication profile by id or name, and null for an unknown one', async () => {
    const Q = 'query($id: ID, $name: String, $c: String){ publicationProfile(newsPublisherId: $id, name: $name, countryCode: $c){ newsPublisherId name displayName countryCode languages homepageUrl categories isOfficial sourceNames } }';
    const byName = (await ask(Q, { name: 'alpha  daily', c: 'nl' })).publicationProfile;
    assert.equal(byName.newsPublisherId, 'publisher-alpha-daily');
    assert.equal(byName.countryCode, 'NL');
    assert.deepEqual(byName.languages, ['nl']);
    assert.deepEqual(byName.sourceNames, ['Alpha Daily']);
    assert.equal(byName.isOfficial, false);
    assert.equal((await ask(Q, { id: 'publisher-beta-post' })).publicationProfile.name, 'Beta Post');
    assert.equal((await ask(Q, { name: 'Nobody', c: 'NL' })).publicationProfile, null);
    assert.equal((await ask(Q, { name: 'Alpha Daily', c: 'US' })).publicationProfile, null);
  });

  it('refuses a profile key that is not an id alone or a name with a country, as the server does', async () => {
    const Q = 'query($id: ID, $name: String, $c: String){ publicationProfile(newsPublisherId: $id, name: $name, countryCode: $c){ name } }';
    for (const variables of [{}, { name: 'Alpha Daily' }, { c: 'NL' }, { id: 'publisher-alpha-daily', name: 'Alpha Daily', c: 'NL' }, { id: 'publisher-alpha-daily', c: 'NL' }]) {
      const res = await fetch(data.graphqlUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: Q, variables }) });
      const body = (await res.json()) as { errors?: Array<{ extensions?: { code?: string } }> };
      assert.equal(body.errors?.[0]?.extensions?.code, 'BAD_PROFILE_KEY', JSON.stringify(variables));
    }
  });
});

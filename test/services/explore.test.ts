import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { FakeArticle } from '../../src/testing';
import { call, killAll, ok, startServicesPod, world } from './helpers';

after(killAll);

const article = (id: string, title: string, publication_name: string, country_code: string, over: Record<string, unknown> = {}): FakeArticle => ({
  _id: id,
  title,
  publication_name,
  country_code,
  language_code: 'en',
  ...over,
});
const ARTICLES = [
  article('a1', 'Harbour bridge opens to cyclists', 'Het Kadeblad', 'NLD', { story_key: 'bridge', geo_tags: [{ city: 'amsterdam', region: 'north holland', countryCode: 'NL' }] }),
  article('a2', 'Harbour bridge opening draws crowds', 'The Harbour Lantern', 'GBR', { story_key: 'bridge' }),
  article('a3', 'Night trains return', 'The Harbour Lantern', 'GBR'),
];
const PLACES = [
  { city: 'Amsterdam', countryCode: 'NL', region: 'North Holland' },
  { city: 'London', countryCode: 'GB', region: 'England' },
];
const AMSTERDAM = { countryCode: 'NL', region: 'North Holland', city: 'Amsterdam', normalized: 'amsterdam' };
const LONDON = { countryCode: 'GB', region: 'England', city: 'London', normalized: 'london' };
const LANTERN = { kind: 'publication', publisherId: 'publisher-the-harbour-lantern', name: 'The Harbour Lantern', country: 'GBR' };
const KADEBLAD = { kind: 'publication', publisherId: 'publisher-het-kadeblad', name: 'Het Kadeblad', country: 'NLD' };

const ids = (tabs: { id: string }[]) => tabs.map((t) => t.id);

test('tabs: the order each kind takes, one side reordered at a time, adds at once, remove and undo, setup', async () => {
  const w = await world({ articles: ARTICLES, places: PLACES });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    assert.deepEqual(ids((await ok(pod, 'explore.tabs')).places), ['world'], 'a new pod has World alone, not the computer’s country');

    const first = await ok(pod, 'explore.add', { kind: 'place', place: AMSTERDAM }, { setup: true });
    const amsterdam = first.places.at(-1).id;
    assert.deepEqual(ids(first.places), ['world', 'country:NL', first.places[2].id, amsterdam]);
    assert.deepEqual(first.places.map((t: any) => t.kind), ['world', 'country', 'region', 'town']);
    assert.deepEqual([first.side, first.open], ['places', 3]);
    const rows = async () => ((await ok(pod, 'display.snapshot', { hashes: {} })).tables.locations.rows as { country_code: string }[]).map((r) => r.country_code);
    assert.deepEqual(await rows(), ['NL'], 'the first country of setup is a place of the person');
    const town = JSON.parse((await pod.ask('client', { file: 'database/services/setting-service', fn: 'getSetting', args: ['onboarding_home_town'] })) as string);
    assert.deepEqual([town.city, town.countryCode, town.placeId], ['Amsterdam', 'NL', amsterdam]);

    // Two at once keep both, and England makes no region tab.
    await Promise.all([ok(pod, 'explore.add', { kind: 'country', alpha2: 'BE' }), ok(pod, 'explore.add', { kind: 'place', place: LONDON })]);
    let tabs = await ok(pod, 'explore.tabs');
    assert.deepEqual(tabs.places.map((t: any) => `${t.kind}:${t.label}`), ['world:World', 'country:Netherlands', 'region:North Holland', 'town:Amsterdam', 'country:Belgium', 'country:United Kingdom', 'town:London']);
    assert.equal(tabs.places[3].full, 'Amsterdam, North Holland, Netherlands');

    await ok(pod, 'explore.add', LANTERN);
    tabs = await ok(pod, 'explore.add', KADEBLAD);
    assert.deepEqual(ids(tabs.publications), ['pub:publisher-the-harbour-lantern', 'pub:publisher-het-kadeblad']);
    assert.equal(tabs.publications[0].full, 'The Harbour Lantern, United Kingdom');
    assert.deepEqual([tabs.side, tabs.open], ['publications', 1]);
    assert.deepEqual((await ok(pod, 'publications.mine')).publications, [], 'a tab is not a star');
    assert.equal((await ok(pod, 'explore.add', KADEBLAD)).publications.length, 2);

    const places = ids(tabs.places);
    const moved = [places[4], ...places.slice(0, 4), ...places.slice(5)]; // World moves like any other tab
    tabs = await ok(pod, 'explore.order', 'places', moved);
    assert.deepEqual(ids(tabs.places), moved);
    tabs = await ok(pod, 'explore.order', 'publications', [...ids(tabs.publications)].reverse());
    assert.deepEqual(ids(tabs.publications), ['pub:publisher-het-kadeblad', 'pub:publisher-the-harbour-lantern']);
    assert.deepEqual(ids(tabs.places), moved, 'the other side keeps its order');

    for (const [side, id] of [['places', 'country:BE'], ['places', amsterdam], ['publications', 'pub:publisher-het-kadeblad']] as const) {
      const before = await ok(pod, 'explore.tabs');
      const gone = await ok(pod, 'explore.remove', side, id);
      assert.ok(!ids(gone[side]).includes(id), `${id} is gone`);
      await ok(pod, 'undo.run', gone.undo);
      assert.deepEqual(ids((await ok(pod, 'explore.tabs'))[side]), ids(before[side]), `${id} is back in its place`);
    }

    // A country of one of the person's places is hidden, not deleted.
    tabs = await ok(pod, 'explore.remove', 'places', 'country:NL');
    assert.ok(!ids(tabs.places).includes('country:NL'));
    assert.deepEqual(await rows(), ['NL'], 'the place stays');
    assert.ok(ids((await ok(pod, 'explore.add', { kind: 'country', alpha2: 'NL' })).places).includes('country:NL'));
    assert.equal((await call(pod, 'explore.remove', 'places', 'world')).error?.code, 'not_found');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('the store on this computer: newest lists, no town search, the add field and search by words', async () => {
  const w = await world({ articles: ARTICLES, places: PLACES, oneComputer: true });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await ok(pod, 'explore.add', { kind: 'country', alpha2: 'NL' });

    const list = await ok(pod, 'explore.list', { id: 'country:NL', sort: 'headlines', after: null });
    assert.deepEqual([list.state, list.sortable, list.hours, ids(list.items), list.items[0].sources], ['ok', false, null, ['a1'], null]);
    assert.equal((await ok(pod, 'explore.list', { id: 'world', sort: 'headlines', after: null })).items.length, 3);

    const found = await ok(pod, 'explore.findPlaces', 'Nether');
    assert.equal(found.towned, false);
    assert.deepEqual([found.countries[0].alpha2, found.countries[0].open], ['NL', 1]);
    assert.deepEqual(await ok(pod, 'explore.findPlaces', ''), { countries: [], towns: [], towned: false });

    const listed = await ok(pod, 'explore.findPublications', '');
    assert.deepEqual(listed.publications.map((p: any) => [p.name, p.countryName, p.open]), [['Het Kadeblad', 'Netherlands', null]]);
    await ok(pod, 'explore.add', KADEBLAD);
    assert.deepEqual((await ok(pod, 'explore.findPublications', '')).publications, [], 'a tab is not offered again');
    assert.deepEqual((await ok(pod, 'explore.findPublications', 'kade')).publications.map((p: any) => p.open), [0], 'typing still finds it');
    assert.equal(w.data.requests.filter((r) => (r.body as { variables?: { query?: string } } | null)?.variables?.query === '').length, 1, 'the list of a country is asked for once');
    w.data.failNext('SearchPublishers', 'INTERNAL_SERVER_ERROR');
    const partly = await ok(pod, 'explore.findPublications', 'kade');
    assert.deepEqual([partly.failed, partly.publications.length], [true, 1], 'what the country has still shows, and says the search failed');

    const hits = await ok(pod, 'explore.search', 'harbour bridge', null);
    assert.deepEqual(ids(hits.items).sort(), ['a1', 'a2']);
    assert.equal(hits.items.find((a: any) => a.id === 'a1').publisher, 'Het Kadeblad');
    w.data.failNext('SearchNewsPage', 'INTERNAL_SERVER_ERROR');
    const failed = await call(pod, 'explore.search', 'quetzal words', null);
    assert.equal(failed.error?.code, 'search_failed');
    assert.doesNotMatch(failed.error!.message, /quetzal/);

    // A town tab from before has nothing here: it is empty, not a news server that cannot be reached.
    const town = (await ok(pod, 'explore.add', { kind: 'place', place: AMSTERDAM })).places.find((t: any) => t.kind === 'town');
    const none = await ok(pod, 'explore.list', { id: town.id, sort: 'latest', after: null });
    assert.deepEqual([none.state, none.items], ['ok', []]);

    w.data.failNext('GetArticlesForPublisher', 'INDEX_NOT_READY');
    const gathering = await ok(pod, 'explore.list', { id: 'pub:publisher-het-kadeblad', sort: 'latest', after: null });
    assert.deepEqual([gathering.state, gathering.items], ['gathering', []]);
    assert.equal((await call(pod, 'explore.list', { id: 'place:NL|x|nowhere', sort: 'latest', after: null })).error?.code, 'not_found');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a full news server: headlines with how many publications, sortable countries, towns', async () => {
  const w = await world({ articles: ARTICLES, places: PLACES });
  try {
    // Only http://127.0.0.1 is read as the store on this computer.
    const config = path.join(w.home, 'pod.json');
    fs.writeFileSync(config, fs.readFileSync(config, 'utf8').replace('//127.0.0.1:', '//localhost:'));
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await ok(pod, 'explore.add', { kind: 'place', place: AMSTERDAM });

    const headlines = await ok(pod, 'explore.list', { id: 'world', sort: 'headlines', after: null });
    assert.deepEqual([headlines.sortable, headlines.hours], [false, 24]);
    assert.deepEqual(headlines.items.map((a: any) => a.sources), [2, null]);
    const country = await ok(pod, 'explore.list', { id: 'country:NL', sort: 'latest', after: null });
    assert.deepEqual([country.sortable, country.hours, ids(country.items)], [true, 48, ['a1']]);
    const town = await ok(pod, 'explore.list', { id: (await ok(pod, 'explore.tabs')).places.at(-1).id, sort: 'headlines', after: null });
    assert.deepEqual([town.sortable, town.hours, ids(town.items)], [false, null, ['a1']]);

    const found = await ok(pod, 'explore.findPlaces', 'Amst');
    assert.equal(found.towned, true);
    assert.deepEqual(found.towns.map((t: any) => [t.name, t.region, t.country, t.open]), [['Amsterdam', 'North Holland', 'Netherlands', 3]]);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

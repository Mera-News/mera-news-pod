import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

// The file is plain JavaScript that archive.mjs runs, so it has no types of its own.
const script = pathToFileURL(path.resolve(__dirname, '..', 'scripts', 'publications.mjs')).href;
const load = async () => ((await import(script)) as { publications(list: unknown): string[][] }).publications;

const feed = (uri: string, more: object = {}) => ({ uri, language_code: 'nl', ...more });
const pub = (name: string, type: string, site: string | null, feeds: object[] = [feed(`https://${name.toLowerCase().replace(/\W/g, '')}.example/rss`)], categories = ['general_news']) => ({
  publication_name: name,
  publication_website_uri: site,
  publication_type: type,
  publication_rss_feed_uris: feeds,
  categories,
});

test('general news media first, then the rest, then doubles, then offices, each in the list order', async () => {
  const rows = (await load())({
    NLD: [
      pub('Office', 'government', 'https://office.example/'),
      pub('Online', 'digital_native', 'https://online.example/'),
      pub('Paper', 'newspaper', 'https://www.paper.example/'),
      pub('Trade', 'newspaper', 'https://trade.example/', undefined, ['business']),
      pub('Paper', 'newspaper', 'https://paper.example/cars/', [feed('https://paper.example/cars/rss', { category: 'Cars' })]),
      pub('Paper Sport', 'digital_native', 'https://paper.example', [feed('https://paper.example/sport/rss')]),
      pub('Radio', 'radio', null),
      pub('Watchdog', 'regulator', 'https://watchdog.example/'),
      pub('Agency', 'wire_agency', 'https://agency.example/'),
    ],
    GLOBAL: [pub('Paper', 'tv', 'https://paper.example/', [feed('https://paper.example/world/rss')])],
  });
  assert.deepEqual(
    rows.map((r) => `${r[1]} ${r[0]}`),
    ['NLD Paper', 'NLD Radio', 'NLD Agency', 'NLD Online', 'NLD Trade', 'NLD Paper', 'NLD Paper Sport', 'NLD Office', 'NLD Watchdog', 'GLOBAL Paper'],
  );
  assert.deepEqual(rows[0], ['Paper', 'NLD', 'nl', 'https://paper.example/rss', 'paper.example']);
  assert.deepEqual(rows[5], ['Paper', 'NLD', 'nl', 'https://paper.example/cars/rss', 'paper.example', 'Cars']);
  assert.equal(rows[1][4], 'radio.example', 'no website: the host of its address');
});

test('the first usable address, once; a publication with none is left out', async () => {
  const rows = (await load())({
    NLD: [
      pub('A', 'tv', 'https://a.example/', [
        feed('https://a.example/broken', { is_valid: false }),
        feed('https://a.example/paid', { gated: true }),
        feed('https://a.example/walled', { bot_protection: true }),
        feed('feed://a.example/odd'),
        feed('https://a.example/good', { language_code: 'en_US' }),
        feed('https://a.example/second'),
      ]),
      pub('B', 'tv', 'https://b.example/', [feed('https://b.example/rss', { gated: true })]),
      pub('Same address', 'tv', 'https://c.example/', [feed('https://a.example/good')]),
      pub('D', 'tv', 'not an address', [feed('https://d.example/rss', { language_code: 'nb' })]),
      pub('E', 'tv', 'https://e.example/', [feed('https://e.example/rss', { language_code: 'zz-nonsense' })]),
    ],
  });
  assert.deepEqual(rows, [
    ['A', 'NLD', 'en', 'https://a.example/good', 'a.example'],
    ['D', 'NLD', 'no', 'https://d.example/rss', 'd.example'],
    ['E', 'NLD', '', 'https://e.example/rss', 'e.example'],
  ]);
});

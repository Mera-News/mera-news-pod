import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FakeArticle } from '../../src/testing';
import { call, killAll, ok, startServicesPod, world } from './helpers';

after(killAll);

const ARTICLES: FakeArticle[] = [
  { _id: 'a1', title: 'Harbour bridge opens to cyclists', publication_name: 'Het Kadeblad', country_code: 'NLD', language_code: 'en' },
  { _id: 'a2', title: 'Night trains return', publication_name: 'The Harbour Lantern', country_code: 'GBR', language_code: 'en' },
];
const ID = 'publisher-het-kadeblad';
const REF = { publisherId: ID, name: 'Het Kadeblad', country: 'NLD' };
const NAMES = ['Het Kadeblad', 'Kadeblad Sport'];

test('preferred, hidden and subscribed under every name, each taken back; the hide ends after 55 s', async () => {
  const w = await world({ articles: ARTICLES });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const client = (file: string, fn: string, ...args: unknown[]) => pod.ask('client', { file, fn, args });
    const prefs = async () => ((await ok(pod, 'display.snapshot', { hashes: {} })).tables.publication_preferences.rows as { status: string }[]).filter((r) => r.status === 'active').length;
    const page = () => ok(pod, 'publications.page', { publisherId: ID });
    const set = (choice: string, ref: object = REF) => ok(pod, 'publications.set', ref, choice);

    let p = await page();
    assert.deepEqual([p.known, p.name, p.choice, p.canSubscribe, p.countryName, p.opened30, p.askSubscribed], [true, 'Het Kadeblad', 'none', true, 'Netherlands', 0, false]);
    assert.equal((await ok(pod, 'publications.page', { name: 'No Such Paper', country: 'NLD' })).known, false);

    // A publisher with two sources: a choice is written under both names.
    await client('database/services/publisher-source-names', 'rememberPublisherSourceNames', ID, NAMES);
    const preferred = await set('preferred');
    assert.equal(preferred.choice, 'preferred');
    assert.equal(await prefs(), 2);
    let mine = await ok(pod, 'publications.mine');
    assert.deepEqual(mine.publications.map((r: any) => [r.publisherId, r.choice]), [[ID, 'preferred']]);
    assert.deepEqual((await ok(pod, 'explore.tabs')).publications, [], 'a star made here makes no Explore tab');

    assert.equal((await set('subscribed')).choice, 'subscribed');
    const unsubscribed = await set('preferred');
    assert.equal(unsubscribed.choice, 'preferred');
    await ok(pod, 'undo.run', unsubscribed.undo);
    // Read from the list: the page would replace the remembered names with the server's one.
    assert.equal((await ok(pod, 'publications.mine')).publications[0].choice, 'subscribed', 'undo brings the subscription back');
    await set('none');
    assert.equal(await prefs(), 0);

    const hidden = await set('hidden');
    assert.equal(hidden.choice, 'hidden');
    await ok(pod, 'undo.run', hidden.undo);
    assert.equal((await page()).choice, 'none', 'undo of a hide restores');

    const kept = await set('hidden');
    assert.deepEqual(await ok(pod, 'publications.keep', kept.undo), { ok: true });
    assert.equal((await call(pod, 'undo.run', kept.undo)).error?.code, 'expired');
    await set('none');
    const old = await set('hidden');
    await pod.ask('later', 56_000);
    assert.equal((await call(pod, 'undo.run', old.undo)).error?.code, 'expired');
    assert.equal((await page()).choice, 'hidden');

    // By name alone: preferred and hidden work, subscribing does not.
    const named = { publisherId: null, name: 'Quay Notes', country: null };
    assert.equal((await set('preferred', named)).choice, 'preferred');
    assert.equal((await call(pod, 'publications.set', named, 'subscribed')).error?.code, 'unknown_publication');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('history, a preferred country, search by name and the publishers of a country', async () => {
  const w = await world({ articles: ARTICLES });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const client = (file: string, fn: string, ...args: unknown[]) => pod.ask('client', { file, fn, args });

    await client('database/services/publication-visit-service', 'recordPublicationVisit', { publicationName: 'Het Kadeblad', countryCode: 'NLD', articleId: 'a1', titleOriginal: 'Harbour bridge opens to cyclists', languageCode: 'en' });
    const history = await ok(pod, 'publications.history', REF);
    assert.deepEqual(history.visits.map((v: any) => [v.article.id, v.article.publisher]), [['a1', 'Het Kadeblad']]);
    assert.equal((await ok(pod, 'publications.page', { publisherId: ID })).opened30, 1);
    const list = await ok(pod, 'publications.articles', { publisherId: ID, sort: 'latest', after: null });
    assert.deepEqual([list.items.map((a: any) => a.id), list.cursor, list.sortable], [['a1'], null, false]);

    await client('database/services/publication-pref-ui-actions', 'setSourcePrefFromUi', { kind: 'country', countryAlpha2: 'NL', label: 'Netherlands' }, 'prioritised');
    assert.deepEqual((await ok(pod, 'publications.mine')).countries.map((c: any) => c.alpha3), ['NLD']);
    const inherited = await ok(pod, 'publications.page', { publisherId: ID });
    assert.deepEqual([inherited.choice, inherited.fromCountry], ['preferred', 'Netherlands']);
    // "No preference" over a preferred country writes nothing and says so.
    assert.equal((await ok(pod, 'publications.set', REF, 'none')).choice, 'preferred');
    const dropped = await ok(pod, 'publications.dropCountry', 'NLD');
    assert.deepEqual((await ok(pod, 'publications.mine')).countries, []);
    await ok(pod, 'undo.run', dropped.undo);
    assert.equal((await ok(pod, 'publications.mine')).countries.length, 1);

    const found = await ok(pod, 'publications.find', 'harbour');
    assert.deepEqual(found.publications.map((r: any) => [r.name, r.choice]), [['The Harbour Lantern', 'none']]);
    assert.deepEqual(await ok(pod, 'publications.find', 'h'), { countries: [], publications: [] });
    const nl = await ok(pod, 'publications.ofCountry', 'NLD', null);
    assert.deepEqual([nl.items.map((r: any) => [r.name, r.choice]), nl.cursor], [[['Het Kadeblad', 'preferred']], null]);

    w.data.failNext('PublicationProfile', 'INTERNAL_SERVER_ERROR');
    const known = await ok(pod, 'publications.page', { name: 'Het Kadeblad', country: 'NLD' });
    assert.deepEqual([known.failed, known.known, known.shownName, known.choice], [true, false, 'Het Kadeblad', 'preferred'], 'what this computer knows still shows');
    w.data.failNext('PublicationProfile', 'INTERNAL_SERVER_ERROR');
    const failed = await call(pod, 'publications.page', { publisherId: 'quetzal' });
    assert.equal(failed.error?.code, 'news_unavailable');
    assert.doesNotMatch(failed.error!.message, /quetzal/i);
    assert.deepEqual(await ok(pod, 'publications.notYet', REF), { ok: true });
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('the news server on this computer has no list by country: its search by no words gives it', async () => {
  const many = Array.from({ length: 130 }, (_, i) => ({ _id: `m${i}`, title: `Item ${i}`, publication_name: `Paper ${String(i).padStart(3, '0')}`, country_code: i < 25 ? 'NLD' : 'GBR' }));
  const w = await world({ articles: [...many, { _id: 'g1', title: 'Everywhere', publication_name: 'Zenith Wire', country_code: 'GLOBAL' }], oneComputer: true });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const first = await ok(pod, 'publications.ofCountry', 'NLD', null);
    assert.deepEqual([first.items.length, first.items[0].name], [20, 'Paper 000']);
    const rest = await ok(pod, 'publications.ofCountry', 'NLD', first.cursor);
    assert.deepEqual([rest.items.map((r: any) => r.name), rest.cursor], [['Paper 020', 'Paper 021', 'Paper 022', 'Paper 023', 'Paper 024'], null]);
    // Past the server's page of 100.
    assert.equal((await ok(pod, 'publications.ofCountry', 'GBR', null)).items[0].name, 'Paper 025');
    assert.equal((await ok(pod, 'publications.find', 'zenith')).publications[0].countryName, 'Worldwide');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

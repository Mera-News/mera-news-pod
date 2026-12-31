import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { parse } from 'graphql';
import * as docs from '../../src/services/onboarding-docs';
import { call, killAll, ok, startServicesPod, until, world } from './helpers';

after(killAll);

test('onboarding documents are news operations the pod passes', () => {
  const { HOST_NEWS_OPERATION_NAMES } = require('mera-news-client/dist/lib/graphql/news-operations') as { HOST_NEWS_OPERATION_NAMES: string[] };
  const names = Object.values(docs).flatMap((q) => parse(q).definitions.map((d: any) => d.name?.value));
  assert.deepEqual(names.sort(), ['GetNewsPublishers', 'PublicationProfile', 'SearchPublishers']);
  for (const name of names) assert.ok(HOST_NEWS_OPERATION_NAMES.includes(name), `${name} is a host news operation`);
});

test('onboarding with no AI service: country, a follow and a fact are saved, the model tasks fall back, and finish marks it done', async () => {
  const w = await world({ config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });

    const started = await ok(pod, 'onboarding.start');
    assert.equal(started.done, false);
    assert.equal(started.step, 'world');
    assert.ok(!started.steps.includes('notifications'));
    assert.ok(started.steps.includes('sources'));
    assert.equal(started.samples.length, 6);
    assert.equal((await call(pod, 'onboarding.go', 'nowhere')).error?.code, 'bad_input');
    assert.equal((await ok(pod, 'onboarding.go', 'country')).step, 'country');

    assert.deepEqual((await ok(pod, 'onboarding.countries', '', 'NL')).countries.map((c: any) => c.alpha3), ['NLD']);
    assert.ok((await ok(pod, 'onboarding.countries', 'nether')).countries.some((c: any) => c.alpha2 === 'NL'));
    assert.equal((await call(pod, 'onboarding.saveCountry', 'XX')).error?.code, 'bad_input');
    const { counts } = await ok(pod, 'onboarding.saveCountry', 'NL');
    assert.equal(counts.country, 'NL');
    assert.equal(counts.facts, 0, 'the country step fact is not counted as a fact');
    assert.ok((await ok(pod, 'profile.get')).facts.some((f: any) => f.statement === 'Lives in the Netherlands'));

    const hot = await ok(pod, 'onboarding.hotTopics');
    assert.equal(hot.fromMera, false);
    assert.equal(hot.loading, false);
    assert.equal(hot.rows.length, 5, 'the example stories');
    assert.deepEqual(await ok(pod, 'onboarding.hotTopics'), hot, 'rows once given stay');

    assert.deepEqual(await ok(pod, 'onboarding.completeFollow', 'Utrecht tram line'), { options: [{ label: 'Utrecht tram line', search: 'Utrecht tram line', own: true }] });
    assert.equal((await call(pod, 'onboarding.follow', 'fact1', { label: 'x', search: 'x' })).error?.code, 'bad_input');
    const { storyId } = await ok(pod, 'onboarding.follow', 'follow1', { label: 'Utrecht tram line', search: 'Utrecht tram line' });
    assert.ok(storyId);
    const afterFollow = await ok(pod, 'onboarding.state');
    assert.equal(afterFollow.counts.follows, 1);
    assert.equal(afterFollow.slots.follow1, storyId);

    const card = await ok(pod, 'onboarding.factCard', 'work as a nurse');
    assert.deepEqual(card.options, ['Work as a nurse'], 'only the typed words');
    assert.equal(card.plans.length, 1);
    assert.equal((await call(pod, 'onboarding.addFact', 'gone', 0, 'replace-or-add')).error?.code, 'unknown_card');
    assert.equal((await call(pod, 'onboarding.addFact', card.cardId, 1, 'replace-or-add')).error?.code, 'bad_input');
    const added = await ok(pod, 'onboarding.addFact', card.cardId, 0, 'replace-or-add');
    assert.deepEqual([added.outcome, added.statement], ['added', 'Work as a nurse']);
    assert.equal((await ok(pod, 'onboarding.state')).counts.facts, 1);
    assert.deepEqual(await ok(pod, 'onboarding.confirmFact', 'fact1', added.factId), { confirmed: true });
    assert.equal((await ok(pod, 'onboarding.state')).slots.fact1, added.factId);
    assert.equal((await call(pod, 'onboarding.topics', 'gone')).error?.code, 'unknown_fact');
    assert.ok(Array.isArray((await ok(pod, 'onboarding.topics', added.factId)).topics));

    const news = await ok(pod, 'onboarding.news');
    assert.deepEqual(news.groups.map((g: any) => g.kind).sort(), ['country', 'fact', 'follow', 'world']);
    assert.deepEqual((await ok(pod, 'onboarding.outlets')).outlets, [], 'the fake has no publishers for the country');

    assert.deepEqual(await ok(pod, 'onboarding.finish'), { done: true });
    await until(() => ok(pod, 'onboarding.state'), (s: any) => s.done === true, 'onboarding to be done');

    assert.equal(w.model.requests.length, 0, 'no model request');
    assert.deepEqual(pod.logs.filter((l) => /blocked request to/.test(l)), [], 'no request to any other address');
    assert.deepEqual(pod.logs.filter((l) => /nurse|tram/i.test(l)), [], 'nothing typed is logged');
  } finally {
    await w.close();
  }
});

test('on the news server on this computer the country\'s publications are listed and the headlines are its newest', async () => {
  const articles = [{ _id: 'a1', title: 'Harbour bridge opens to cyclists', publication_name: 'Het Kadeblad', country_code: 'NLD' }];
  const w = await world({ config: { ai: undefined }, articles, oneComputer: true });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await ok(pod, 'onboarding.saveCountry', 'NL');
    assert.deepEqual((await ok(pod, 'onboarding.outlets')).outlets.map((o: any) => o.name), ['Het Kadeblad']);
    const news = await until(() => ok(pod, 'onboarding.news'), (n: any) => n.groups.every((g: any) => g.status !== 'loading'), 'the headlines');
    assert.deepEqual(news.groups.map((g: any) => [g.kind, g.cards.length]).sort(), [['country', 1], ['world', 1]]);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

/** The fake data server has no worldHeadlines: answer it here with these headlines and pass the rest through. */
async function withWorldHeadlines(home: string, upstream: string, titles: string[]): Promise<() => Promise<void>> {
  const now = new Date().toISOString();
  const headlines = titles.map((title, i) => ({
    stableClusterId: `s-${i}`,
    clusterSize: 1,
    article: { _id: `w-${i}`, title, title_en_internal_only: null, description: null, description_en_internal_only: null, pubDate: now, article_url: `https://example.org/${i}`, image_url: null, creator: null, source_uri: null, original_language_code: 'en', geo_tags: [], event_type: null, entities: [], publicationSource: { _id: `p-${i}`, publication_name: 'Example Daily', country_code: 'NLD' } },
  }));
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString('utf8');
    let name = '';
    try {
      name = JSON.parse(body).operationName ?? '';
    } catch {}
    if (name.startsWith('GetWorldHeadlines')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data: { worldHeadlines: { headlines, pageInfo: { hasNextPage: false, endCursor: null }, editionBuiltAt: now, facets: [] } } }));
    }
    const up = await fetch(upstream + req.url, { method: req.method, headers: { 'content-type': 'application/json' }, body: req.method === 'POST' ? body : undefined });
    res.writeHead(up.status, { 'content-type': up.headers.get('content-type') ?? 'application/json' });
    res.end(Buffer.from(await up.arrayBuffer()));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const file = path.join(home, 'pod.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  cfg.dataServer.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fs.writeFileSync(file, JSON.stringify(cfg));
  return () => new Promise((r) => (server.closeAllConnections(), server.close(() => r())));
}

test('hot topics ask the model once per country and language, even when asked twice at once', async () => {
  const hints = (body: { messages: { role: string; content: string }[] }) => body.messages.some((m) => m.content.includes('Write every hint in'));
  const w = await world({
    model: { responder: (body) => (hints(body) ? JSON.stringify({ hints: [{ text: 'Housing plan', headline: 1 }, { text: 'Port strike', headline: 2 }] }) : 'ok') },
  });
  const closeProxy = await withWorldHeadlines(w.home, w.data.origin, ['Dutch cabinet agrees on housing plan', 'Rotterdam port strike ends']);
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await ok(pod, 'onboarding.start');
    await ok(pod, 'onboarding.saveCountry', 'NL');
    const [a, b] = await Promise.all([ok(pod, 'onboarding.hotTopics'), ok(pod, 'onboarding.hotTopics')]);
    assert.deepEqual(a, b);
    assert.deepEqual(a, { rows: ['Housing plan', 'Port strike'], fromMera: true, loading: false });
    assert.equal(w.model.bodies.filter(hints).length, 1, 'one hot topics request');
  } finally {
    await w.close();
    await closeProxy();
  }
});

test('a story followed while a read is under way shows its news at once, one card a story', async () => {
  // More than the news server gives in one request.
  const many = Array.from({ length: 70 }, (_, i) => ({ _id: `m${i}`, title: `Report ${i} on the line`, story_key: 'many' }));
  const w = await world({
    articles: [
      { _id: 'a', title: 'Tram line opens in Utrecht', story_key: 'opens' },
      { _id: 'b', title: 'Utrecht opens its new tram line', story_key: 'opens' },
      { _id: 'c', title: 'Drivers strike on the Utrecht tram' },
      ...many,
    ],
    topics: { 'utrecht tram line': ['a', 'b', 'c', ...many.map((m) => m._id)] },
  });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true); // as while an earlier read is still rating its articles
    await until(() => pod.ask('readsRunning'), (r) => r === false, 'the first read to end');
    await ok(pod, 'onboarding.follow', 'follow1', { label: 'The new tram', search: 'Utrecht tram line' });
    const group = (await ok(pod, 'onboarding.news')).groups.find((g: any) => g.kind === 'follow');
    assert.equal(group.status, 'ready');
    assert.equal(group.cards.length, 3);
    assert.ok(group.cards.every((c: any) => c.title && c.publisher && c.link));
  } finally {
    await w.close();
  }
});

test('a fact read: typed words alone without a country; a reading that says the same replaces them; its days are saved', async () => {
  const asked: string[] = [];
  const statement = 'On a Japan trip from 3 May 2031 to 20 May 2031';
  const w = await world({
    model: {
      responder: (body) => {
        const text = JSON.stringify(body);
        if (!text.includes('Japan trip in May')) return 'ok';
        asked.push(text);
        return JSON.stringify({ versions: [{ fact: 1, display: statement, statement, kind: 'generic', same: true }], things: ['Japan trip in May'], ask: { question: 'For work?', options: ['Yes', 'No'] } });
      },
    },
  });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true);
    const bare = await ok(pod, 'onboarding.factCard', 'Japan trip in May');
    assert.deepEqual([bare.options, bare.ask, asked.length], [['Japan trip in May'], null, 0], 'no country, so no model call');

    await ok(pod, 'onboarding.saveCountry', 'NL');
    const card = await ok(pod, 'onboarding.factCard', 'Japan trip in May');
    assert.deepEqual(card.options, [statement], 'the typed words are left out');
    assert.deepEqual(card.ask, { question: 'For work?', options: ['Yes', 'No'] });
    assert.doesNotMatch(asked[0], /News asked for from/, 'the home country is known');
    assert.deepEqual([card.days.startsAt, card.days.endsAt], ['2031-05-03', '2031-05-20']);
    assert.ok(card.days.weekBefore < card.days.startsAt);

    const facts = async () => (await ok(pod, 'facts.cards')).facts;
    const before = (await facts()).length;
    assert.equal((await call(pod, 'onboarding.addFact', card.cardId, 0, 'replace-or-add', { endsAt: '2020-01-01' })).error?.code, 'bad_day');
    assert.equal((await facts()).length, before, 'nothing was saved');
    const added = await ok(pod, 'onboarding.addFact', card.cardId, 0, 'replace-or-add', { startsAt: card.days.weekBefore, endsAt: card.days.endsAt });
    const saved = (await facts()).find((f: { id: string }) => f.id === added.factId);
    assert.deepEqual([saved.startsAt, saved.endsAt], [card.days.weekBefore, '2031-05-20']);
  } finally {
    await w.close();
  }
});

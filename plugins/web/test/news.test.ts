import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PodServices, Snapshot } from 'mera-news-pod/plugin-api';
import { signedIn, type Running } from './helpers';

type Body = { operationName: string; query: string; variables: Record<string, any> };

/** A news.graphql stub that records each request and answers by operation name. */
function news(answers: Record<string, (b: Body) => unknown>) {
  const calls: Body[] = [];
  const graphql = async (b: unknown) => {
    calls.push(b as Body);
    const answer = answers[(b as Body).operationName];
    return (answer ? answer(b as Body) : { errors: [{ message: 'no', extensions: { code: 'NOT_ALLOWED' } }] }) as any;
  };
  return { calls, news: { graphql } as PodServices['news'] };
}

/** Every key anywhere in a reply. */
const keys = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(keys) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)]) : []);
function assertNoArticleText(reply: unknown) {
  assert.deepEqual(keys(reply).filter((k) => /description/i.test(k)), [], 'no description key');
  assert.doesNotMatch(JSON.stringify(reply), /SECRET/);
}

async function using<T>(r: Running, fn: () => Promise<T>) {
  try {
    return await fn();
  } finally {
    await r.stop();
  }
}

test('countries: the person\'s from their places, their own country first then as added (no weight, no role), and every country Mera News has, by name', async () => {
  const held: Record<string, string>[] = [];
  const table = (rows?: Record<string, unknown>[]) => ({ hash: 'h', mode: 'replace' as const, ...(rows ? { rows } : {}) });
  const display = {
    snapshot: async (o: { hashes?: Record<string, string> } = {}): Promise<Snapshot> => {
      held.push(o.hashes ?? {});
      return {
        schemaVersion: 1,
        registry: 1,
        tables: {
          // The residence fact names the own country; an older row's role 'home' decides nothing.
          facts: { ...table([{ id: 'f-home', statement: 'Lives in Utrecht', metadata_json: JSON.stringify({ places: ['NL'] }), created_at: 7 }]), hash: 'f1' },
          article_suggestions: { ...table([{ description_en: 'SECRET BODY TEXT' }]), hash: 's1' },
          // Stored weights are ignored: by weight this would read USA, DEU, NLD.
          locations: table([
            { country_code: 'us', weight: 0.9, role: 'not a role', created_at: 3 },
            { country_code: 'IN', weight: 0.5, valid_until: Date.now() - 1000, created_at: 1 },
            { country_code: 'DE', weight: 0.1, role: 'home', created_at: 2 },
            { country_code: 'NL', weight: 0.3, role: 'interest', created_at: 6 },
            { country_code: 'ZZ', weight: 1, created_at: 4 },
            { country_code: 'NL', weight: 0.1, city: 'Utrecht', created_at: 5 },
          ]),
        },
      };
    },
  } as unknown as PodServices['display'];
  const { news: n } = news({ AllCountries: () => ({ data: { allCountries: ['NLD', 'DEU', 'GLOBAL', 'XKK', 'QQQ'] } }) });
  const { r, get } = await signedIn({ services: { news: n, display } });
  await using(r, async () => {
    const res = await get('/api/countries/');
    assert.deepEqual(res.body, {
      yours: [
        { code: 'NLD', name: 'Netherlands', flag: '\u{1F1F3}\u{1F1F1}' },
        { code: 'DEU', name: 'Germany', flag: '\u{1F1E9}\u{1F1EA}' },
        { code: 'USA', name: 'United States', flag: '\u{1F1FA}\u{1F1F8}' },
      ],
      all: [
        { code: 'DEU', name: 'Germany', flag: '\u{1F1E9}\u{1F1EA}' },
        { code: 'XKK', name: 'Kosovo', flag: '\u{1F1FD}\u{1F1F0}' },
        { code: 'NLD', name: 'Netherlands', flag: '\u{1F1F3}\u{1F1F1}' },
        { code: 'QQQ', name: 'QQQ' },
      ],
    });
    await get('/api/countries/');
    assert.deepEqual(held, [{}, { article_suggestions: 's1' }], 'the second read holds every table but places and facts');
    assertNoArticleText(res.body);
  });
});

test('countries: with no residence fact, the country typed at onboarding comes first', async () => {
  const display = {
    snapshot: async (): Promise<Snapshot> => ({
      schemaVersion: 1,
      registry: 1,
      tables: {
        facts: { hash: 'f', mode: 'replace' as const, rows: [{ id: 'f1', statement: 'Follows cycling', metadata_json: JSON.stringify({ places: ['EU', 'FR'] }) }] },
        locations: {
          hash: 'l',
          mode: 'replace' as const,
          rows: [
            { country_code: 'FR', provenance: 'chat', created_at: 1 },
            { country_code: 'IN', provenance: 'user', city: 'Pune', created_at: 2 },
            { country_code: 'DE', provenance: 'user', created_at: 3 },
          ],
        },
      },
    }),
  } as unknown as PodServices['display'];
  const { news: n } = news({ AllCountries: () => ({ data: { allCountries: [] } }) });
  const { r, get } = await signedIn({ services: { news: n, display } });
  await using(r, async () => {
    const res = await get('/api/countries/');
    assert.deepEqual((res.body as { yours: { code: string }[] }).yours.map((c) => c.code), ['DEU', 'FRA', 'IND']);
  });
});

const countriesFrom = async (facts: Record<string, unknown>[], locations: Record<string, unknown>[]) => {
  const display = {
    snapshot: async (): Promise<Snapshot> => ({
      schemaVersion: 1,
      registry: 1,
      tables: {
        facts: { hash: 'f', mode: 'replace' as const, rows: facts },
        locations: { hash: 'l', mode: 'replace' as const, rows: locations },
      },
    }),
  } as unknown as PodServices['display'];
  const { news: n } = news({ AllCountries: () => ({ data: { allCountries: [] } }) });
  const { r, get } = await signedIn({ services: { news: n, display } });
  let codes: string[] = [];
  await using(r, async () => {
    codes = ((await get('/api/countries/')).body as { yours: { code: string }[] }).yours.map((c) => c.code);
  });
  return codes;
};

test('countries: the onboarding country is the first one added, whatever the row order, and never an older family row', async () => {
  const codes = await countriesFrom([], [
    { country_code: 'IN', provenance: 'user', created_at: 5 },
    { country_code: 'ES', provenance: 'user', role: 'family', created_at: 0 },
    { country_code: 'DE', provenance: 'user', role: 'place', created_at: 3 },
  ]);
  assert.deepEqual(codes, ['DEU', 'ESP', 'IND']);
});

test('countries: a bloc in a residence fact\'s places is skipped for the country after it', async () => {
  const codes = await countriesFrom(
    [{ id: 'f-home', statement: 'Lives in Utrecht', metadata_json: JSON.stringify({ places: ['EU', 'NL'] }) }],
    [
      { country_code: 'DE', provenance: 'user', created_at: 1 },
      { country_code: 'NL', provenance: 'llm', created_at: 2 },
    ],
  );
  assert.deepEqual(codes, ['NLD', 'DEU']);
});

test('a refused key and a news server that cannot answer say what to do; no request without a session', async () => {
  const display = { snapshot: async (): Promise<Snapshot> => ({ schemaVersion: 1, registry: 1, tables: {} }) } as unknown as PodServices['display'];
  let refused = true;
  const { news: n } = news({
    AllCountries: () => {
      if (!refused) throw new Error('socket secret-123');
      return { errors: [{ message: 'key secret-123 refused', extensions: { code: 'UNAUTHENTICATED' } }] };
    },
  });
  const { r, get } = await signedIn({ services: { news: n, display } });
  await using(r, async () => {
    const no = await get('/api/countries/');
    assert.equal(no.status, 400);
    assert.equal(no.body.error, 'key_refused');
    assert.match(no.body.next, /secrets\.json/);
    refused = false;
    const down = await get('/api/countries/');
    assert.equal(down.body.error, 'news_unavailable');
    assert.doesNotMatch(JSON.stringify([no.body, down.body]) + r.logs.join('\n'), /secret-123/);
    assert.equal((await r.request({ path: '/api/countries/' })).status, 401);
    assert.equal((await r.request({ path: '/api/countries/', method: 'POST', headers: { origin: r.origin(), 'content-type': 'application/json' }, body: '{}' })).status, 405);
  });
});

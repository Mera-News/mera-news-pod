import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultSchemaPath, startFakeDataServer } from '../../src/testing';
import { createNewsSource } from '../../src/services/news-source';
import { removeDir } from '../remove-dir';

const KEY = 'mera_dk_live_0123456789abcdef';

async function setup(start = { dataServer: { url: 'http://127.0.0.1:9', other: 1 }, language: 'en' } as object) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pod-news-source-'));
  const paths = { configFile: path.join(home, 'pod.json'), secretsFile: path.join(home, 'secrets.json') };
  fs.writeFileSync(paths.configFile, JSON.stringify(start));
  const data = await startFakeDataServer({ schemaPath: defaultSchemaPath(), articles: [], topics: {}, apiKey: KEY });
  const service = createNewsSource({ paths, fetch, base: data.origin });
  const out: string[] = [];
  const write = (stream: NodeJS.WriteStream) => {
    const real = stream.write;
    // Passed on: swallowing it would also swallow the test reporter's own lines.
    stream.write = ((...a: Parameters<typeof real>) => (out.push(String(a[0])), real.apply(stream, a))) as typeof stream.write;
    return () => void (stream.write = real);
  };
  const restore = [write(process.stdout), write(process.stderr)];
  return {
    paths,
    service,
    out,
    read: (file: string) => fs.readFileSync(file, 'utf8'),
    async close() {
      restore.forEach((r) => r());
      await data.close();
      removeDir(home);
    },
  };
}

test('a refused key throws data_key_refused and changes no file', async () => {
  const s = await setup();
  try {
    const before = s.read(s.paths.configFile);
    await assert.rejects(s.service.set({ kind: 'mera', apiKey: 'wrong-key-0123456789' }), (e: any) => e.code === 'data_key_refused');
    assert.equal(s.read(s.paths.configFile), before);
    assert.ok(!fs.existsSync(s.paths.secretsFile));
  } finally {
    await s.close();
  }
});

test('a key the real server refuses with HTTP 200 and UNAUTHENTICATED is refused, though introspection answers without a key', async () => {
  const s = await setup();
  try {
    // The real data server's key guard runs on resolvers only: introspection answers any key, and a
    // resolver refuses a wrong one with HTTP 200 and an UNAUTHENTICATED error.
    const realServer = (async (_url: string, init: RequestInit) => {
      const { query } = JSON.parse(String(init.body)) as { query: string };
      const body = /__type|__schema/.test(query)
        ? { data: { __type: { fields: [] } } }
        : { data: null, errors: [{ message: 'Invalid API key', extensions: { code: 'UNAUTHENTICATED' } }] };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const service = createNewsSource({ paths: s.paths, fetch: realServer, base: 'https://data.example' });
    const before = s.read(s.paths.configFile);
    await assert.rejects(service.set({ kind: 'mera', apiKey: 'wrong-key-0123456789' }), (e: any) => e.code === 'data_key_refused');
    assert.equal(s.read(s.paths.configFile), before);
    assert.ok(!fs.existsSync(s.paths.secretsFile));
  } finally {
    await s.close();
  }
});

test('an accepted key is saved at 0600 with the address, the other pod.json keys kept, and is never logged', async () => {
  const s = await setup();
  try {
    const done = await s.service.set({ kind: 'mera', apiKey: ` ${KEY} ` });
    assert.deepEqual([done.set, done.check?.state], [true, 'ok']);
    assert.equal(JSON.parse(s.read(s.paths.secretsFile)).dataApiKey, KEY);
    const config = JSON.parse(s.read(s.paths.configFile));
    assert.deepEqual(config, { dataServer: { url: 'https://api.mera.news', other: 1 }, language: 'en' });
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(s.paths.secretsFile).mode & 0o777, 0o600);
      assert.equal(fs.statSync(s.paths.configFile).mode & 0o777, 0o600);
    }
    assert.deepEqual(await s.service.get(), { kind: 'mera', url: 'https://api.mera.news', keySaved: true, keyFromApp: false, other: null });
    assert.ok(!s.out.join('').includes(KEY), 'the key is never printed');
  } finally {
    await s.close();
  }
});

test('a change saved to pod.json while the key is checked is kept', async () => {
  const s = await setup();
  try {
    const slow = (async () => {
      // The AI service is saved while the key check is in flight.
      const config = JSON.parse(s.read(s.paths.configFile));
      fs.writeFileSync(s.paths.configFile, JSON.stringify({ ...config, ai: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'm' } }));
      return new Response(JSON.stringify({ data: { recentArticleCount: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    await createNewsSource({ paths: s.paths, fetch: slow, base: 'https://data.example' }).set({ kind: 'mera', apiKey: KEY });
    const config = JSON.parse(s.read(s.paths.configFile));
    assert.deepEqual(config.ai, { baseUrl: 'http://127.0.0.1:11434/v1', model: 'm' });
    assert.equal(config.dataServer.url, 'https://api.mera.news');
  } finally {
    await s.close();
  }
});

test('a short key is bad_input and an unreachable server is data_server_unreachable, with nothing saved', async () => {
  const s = await setup();
  try {
    await assert.rejects(s.service.set({ kind: 'mera', apiKey: 'short' }), (e: any) => e.code === 'bad_input');
    const down = createNewsSource({ paths: s.paths, fetch, base: 'http://127.0.0.1:9' });
    await assert.rejects(down.set({ kind: 'mera', apiKey: KEY }), (e: any) => e.code === 'data_server_unreachable');
    assert.ok(!fs.existsSync(s.paths.secretsFile));
  } finally {
    await s.close();
  }
});

test('own sources take only a loopback address, keep a saved key, and get() names the kind of each address', async () => {
  const s = await setup();
  try {
    await s.service.set({ kind: 'mera', apiKey: KEY });
    await assert.rejects(s.service.set({ kind: 'own', url: 'https://example.com' }), (e: any) => e.code === 'bad_input');
    await assert.rejects(s.service.set({ kind: 'own', url: 'http://127.0.0.1:8787/x' }), (e: any) => e.code === 'bad_input');
    await s.service.set({ kind: 'own', url: 'http://127.0.0.1:8787' });
    assert.deepEqual(await s.service.get(), { kind: 'own', url: 'http://127.0.0.1:8787', keySaved: true, keyFromApp: false, other: null });
    fs.writeFileSync(s.paths.configFile, JSON.stringify({ dataServer: { url: 'https://news.example.org' } }));
    assert.equal((await s.service.get()).kind, 'other');
  } finally {
    await s.close();
  }
});

const MERA = 'https://api.mera.news';
const D = 'https://news.example.org';
const K1 = 'mera_dk_live_first_0123456789';
const K2 = 'mera_dk_live_second_012345678';
const DKEY = 'the-other-servers-own-key';

type Server = (body: { query: string }, key: string | undefined) => { status?: number; body?: unknown; text?: string; fail?: string };
const good: Server = () => ({ body: { data: { recentArticleCount: 7, newsServerStatus: { lastArticleAt: '2030-01-01T00:00:00.000Z', vectorIndexState: 'ready' } } } });
const errorOf = (code: string, status = 200): Server => () => ({ status, body: { data: null, errors: [{ message: 'no', extensions: { code } }] } });

/** A service whose network is one function per origin; `sent` is every key each origin was given. */
function net(servers: Record<string, Server>, o: { start?: object; keyFromEnv?: boolean; secrets?: object } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pod-news-source-'));
  const paths = { configFile: path.join(home, 'pod.json'), secretsFile: path.join(home, 'secrets.json') };
  fs.writeFileSync(paths.configFile, JSON.stringify(o.start ?? { dataServer: { url: 'http://127.0.0.1:8788' } }));
  if (o.secrets) fs.writeFileSync(paths.secretsFile, JSON.stringify(o.secrets), { mode: 0o600 });
  const sent: { url: string; key: string | undefined; query: string }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    const key = (init.headers as Record<string, string>)['x-api-key'];
    const body = JSON.parse(String(init.body)) as { query: string };
    sent.push({ url, key, query: body.query });
    const server = servers[new URL(url).origin];
    const r = server ? server(body, key) : { fail: 'ENOTFOUND' };
    if (r.fail) throw new TypeError('fetch failed', { cause: Object.assign(new Error(r.fail), { code: r.fail }) });
    return new Response(r.text ?? JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  const service = createNewsSource({ paths, fetch: fake, keyFromEnv: o.keyFromEnv });
  const url = () => JSON.parse(fs.readFileSync(paths.configFile, 'utf8')).dataServer.url as string;
  const secrets = () => (fs.existsSync(paths.secretsFile) ? (JSON.parse(fs.readFileSync(paths.secretsFile, 'utf8')) as Record<string, string>) : {});
  return { paths, service, sent, url, secrets, close: () => removeDir(home) };
}

const code = (c: string, message?: RegExp) => (e: any) => {
  assert.equal(e.code, c, e.message);
  if (message) assert.match(e.message, message);
  return true;
};

test('each failure of the Mera News key has its own words and saves nothing', async () => {
  const cases: [Server, string, RegExp][] = [
    [errorOf('UNAUTHENTICATED'), 'data_key_refused', /did not accept this key/],
    [() => ({ status: 401, body: {} }), 'data_key_refused', /did not accept/],
    [() => ({ fail: 'ECONNREFUSED' }), 'data_server_unreachable', /could not be reached/],
    [() => ({ status: 502, text: '<html>' }), 'data_server_unreachable', /did not answer properly/],
    [() => ({ text: '<html>' }), 'data_server_unreachable', /did not answer properly/],
  ];
  for (const [server, c, words] of cases) {
    const s = net({ [MERA]: server });
    try {
      await assert.rejects(s.service.set({ kind: 'mera', apiKey: K1 }), code(c, words));
      assert.deepEqual([s.url(), s.secrets()], ['http://127.0.0.1:8788', {}]);
    } finally {
      s.close();
    }
  }
});

test('a key at its daily limit is saved and the check says so', async () => {
  const s = net({ [MERA]: errorOf('TOO_MANY_REQUESTS', 429) });
  try {
    assert.equal((await s.service.set({ kind: 'mera', apiKey: K1 })).check?.state, 'limit');
    assert.deepEqual([s.url(), s.secrets().dataApiKey, s.secrets().meraApiKey], [MERA, K1, K1]);
  } finally {
    s.close();
  }
});

test('no key uses the saved one, and without one says so', async () => {
  const s = net({ [MERA]: good });
  try {
    await assert.rejects(s.service.set({ kind: 'mera' }), code('no_saved_key'));
    await s.service.set({ kind: 'mera', apiKey: K1 });
    await s.service.set({ kind: 'own', url: 'http://127.0.0.1:8788' });
    assert.equal(s.secrets().dataApiKey, undefined, 'no key beside the news server on this computer');
    assert.equal((await s.service.get()).keySaved, true);
    s.sent.length = 0;
    assert.equal((await s.service.set({ kind: 'mera' })).check?.state, 'ok');
    assert.deepEqual(s.sent.map((r) => r.key), [K1]);
    assert.equal(s.secrets().dataApiKey, K1);
  } finally {
    s.close();
  }
});

test('a settings file that cannot be read is config_unreadable', async () => {
  const s = net({ [MERA]: good });
  try {
    fs.writeFileSync(s.paths.configFile, '{');
    await assert.rejects(s.service.set({ kind: 'mera', apiKey: K1 }), (e: any) => e.code === 'config_unreadable' && e.next.includes(s.paths.configFile));
  } finally {
    s.close();
  }
});

test('each failure of another news server has its own words and saves nothing', async () => {
  const cases: [Server, string, RegExp][] = [
    [() => ({ fail: 'ENOTFOUND' }), 'data_server_unreachable', /^Nothing answered at news\.example\.org\./],
    [() => ({ fail: 'DEPTH_ZERO_SELF_SIGNED_CERT' }), 'bad_certificate', /certificate is not trusted/],
    [() => ({ status: 404, text: 'not here' }), 'not_a_news_server', /is not a news server/],
    [() => ({ body: { hello: 'world' } }), 'not_a_news_server', /is not a news server/],
    [errorOf('GRAPHQL_VALIDATION_FAILED', 400), 'too_old', /is too old for this Mera News/],
    [errorOf('UNAUTHENTICATED'), 'data_key_refused', /did not accept this key/],
    [errorOf('SEARCH_NOT_OFFERED'), 'search_off', /runs without a key/],
  ];
  for (const [server, c, words] of cases) {
    const s = net({ [D]: server });
    try {
      await assert.rejects(s.service.set({ kind: 'other', url: D, apiKey: DKEY }), code(c, words));
      assert.deepEqual([s.url(), s.secrets()], ['http://127.0.0.1:8788', {}]);
    } finally {
      s.close();
    }
  }
});

test('an address is checked before anything is sent: plain http only on this network', async () => {
  const s = net({});
  try {
    for (const url of ['news.example.org', 'ftp://a.example', 'https://u:p@a.example', 'https://a.example/?q=1', '', 'localhost:3002']) {
      await assert.rejects(s.service.set({ kind: 'other', url }), code('bad_input', /not a web address/), url);
    }
    for (const url of ['http://news.example.org', 'http://8.8.8.8', 'http://10.example.com', 'http://172.32.0.1']) {
      await assert.rejects(s.service.set({ kind: 'other', url }), code('insecure_address', /unprotected/), url);
    }
    await assert.rejects(s.service.set({ kind: 'other', url: MERA }), code('bad_input'));
    await assert.rejects(s.service.set({ kind: 'other' }), code('no_saved_server'));
    assert.equal(s.sent.length, 0);
    // These are tried, and nothing is there.
    for (const url of ['http://192.168.1.4:3002', 'http://10.0.0.2', 'http://172.20.0.1', 'http://nas:3002', 'http://box.local', 'http://[::1]:3002']) {
      await assert.rejects(s.service.set({ kind: 'other', url }), code('data_server_unreachable'), url);
    }
  } finally {
    s.close();
  }
});

test('a server with no articles or a search index still building is connected, /graphql or not, with or without a key', async () => {
  const empty: Server = () => ({ body: { data: { recentArticleCount: 0, newsServerStatus: { lastArticleAt: null, vectorIndexState: null } } } });
  const building: Server = () => ({ body: { data: { recentArticleCount: 0, newsServerStatus: { lastArticleAt: null, vectorIndexState: 'building' } } } });
  const notReady: Server = ({ query }) =>
    query.includes('NewsServerTimes') ? { body: { data: { newsServerStatus: { lastArticleAt: '2030-01-01T00:00:00.000Z', vectorIndexState: 'building' } } } } : errorOf('INDEX_NOT_READY')({ query }, undefined);
  for (const [server, state, lastArticleAt] of [[empty, 'ok', null], [building, 'getting_ready', null], [notReady, 'getting_ready', '2030-01-01T00:00:00.000Z']] as const) {
    const s = net({ [D]: server });
    try {
      const r = await s.service.set({ kind: 'other', url: `${D}/graphql/`, apiKey: '' });
      assert.deepEqual([r.check?.state, r.check?.lastArticleAt], [state, lastArticleAt]);
      assert.deepEqual([s.url(), s.secrets().dataApiKey, s.sent[0].url, s.sent[0].key], [D, undefined, `${D}/graphql`, undefined]);
      assert.match(s.sent[0].query, /searchNewsPage/);
      assert.equal((await s.service.get()).other?.host, 'news.example.org');
    } finally {
      s.close();
    }
  }
});

test('the test question is one the real schema answers, for both kinds of server', async () => {
  const s = await setup();
  try {
    await s.service.set({ kind: 'mera', apiKey: KEY });
    const origin = JSON.parse(s.read(s.paths.configFile)).dataServer.url;
    assert.equal(origin, MERA);
    const data = await startFakeDataServer({ schemaPath: defaultSchemaPath(), articles: [], topics: {}, apiKey: DKEY });
    try {
      assert.equal((await s.service.set({ kind: 'other', url: data.origin, apiKey: DKEY })).check?.state, 'ok');
      assert.equal((await s.service.check()).state, 'ok');
      assert.equal(data.requests.length, 2);
    } finally {
      await data.close();
    }
  } finally {
    await s.close();
  }
});

test('each key stays with its own address through every change', async () => {
  const s = net({ [MERA]: good, [D]: good });
  try {
    await s.service.set({ kind: 'mera', apiKey: K1 });
    await s.service.set({ kind: 'other', url: D, apiKey: DKEY });
    await s.service.set({ kind: 'mera', apiKey: K2 });
    s.sent.length = 0;
    await s.service.set({ kind: 'other' });
    assert.deepEqual([s.url(), s.secrets().dataApiKey, s.sent[0].key, s.sent[0].url], [D, DKEY, DKEY, `${D}/graphql`]);
    s.sent.length = 0;
    await s.service.set({ kind: 'mera' });
    assert.deepEqual([s.secrets().dataApiKey, s.sent.map((r) => r.key)], [K2, [K2]]);
    // A new address never gets a saved key by itself.
    s.sent.length = 0;
    await assert.rejects(s.service.set({ kind: 'other', url: 'https://else.example' }), code('data_server_unreachable'));
    assert.equal(s.sent[0].key, undefined);
  } finally {
    s.close();
  }
});

test('a server set by hand keeps its key, which never reaches Mera News', async () => {
  const s = net({ [MERA]: good, [D]: good }, { start: { dataServer: { url: D } }, secrets: { dataApiKey: DKEY } });
  try {
    assert.equal((await s.service.get()).keySaved, false);
    await assert.rejects(s.service.set({ kind: 'mera' }), code('no_saved_key'));
    await s.service.set({ kind: 'mera', apiKey: K1 });
    assert.ok(s.sent.every((r) => r.key !== DKEY));
    assert.deepEqual((await s.service.get()).other, { host: 'news.example.org', url: D });
    await s.service.set({ kind: 'other' });
    assert.equal(s.secrets().dataApiKey, DKEY);
  } finally {
    s.close();
  }
});

test('a stop after any write leaves no key beside another address', async () => {
  const changes = [{ kind: 'mera' }, { kind: 'mera', apiKey: K2 }, { kind: 'own', url: 'http://127.0.0.1:8788' }] as const;
  const keyOf: Record<string, string[]> = { [D]: [DKEY], [MERA]: [K1, K2] };
  const real = fs.renameSync;
  for (const change of [...changes, { kind: 'other', url: 'https://else.example', apiKey: 'else-key-000000000' } as const]) {
    for (let writes = 0; writes < 8; writes++) {
      const s = net({ [MERA]: good, [D]: good, 'https://else.example': good }, { start: { dataServer: { url: D } }, secrets: { dataApiKey: DKEY, meraApiKey: K1 } });
      let left = writes;
      fs.renameSync = ((...a: Parameters<typeof real>) => {
        if (left-- <= 0) throw new Error('stopped');
        real(...a);
      }) as typeof real;
      try {
        await s.service.set(change).catch(() => {});
      } finally {
        fs.renameSync = real;
      }
      const { dataApiKey, meraApiKey, otherServer } = s.secrets();
      const allowed = s.url() === 'https://else.example' ? ['else-key-000000000'] : (keyOf[s.url()] ?? []);
      assert.ok(!dataApiKey || allowed.includes(dataApiKey), `${change.kind} after ${writes} writes: ${s.url()} has ${dataApiKey}`);
      assert.ok(meraApiKey === K1 || meraApiKey === K2);
      if (otherServer) assert.ok([`${D} ${DKEY}`, 'https://else.example else-key-000000000'].includes(Object.values(JSON.parse(otherServer)).join(' ')));
      s.close();
    }
  }
});

test('forget is refused for the one in use, and a forgotten key does not come back', async () => {
  const s = net({ [MERA]: good, [D]: good });
  try {
    await s.service.set({ kind: 'mera', apiKey: K1 });
    await assert.rejects(s.service.forget('mera'), code('in_use'));
    await s.service.set({ kind: 'other', url: D, apiKey: DKEY });
    await assert.rejects(s.service.forget('other'), code('in_use'));
    assert.deepEqual(await s.service.forget('mera'), { ok: true });
    assert.deepEqual([(await s.service.get()).keySaved, s.secrets().dataApiKey], [false, DKEY]);
    await s.service.set({ kind: 'own', url: 'http://127.0.0.1:8788' });
    await s.service.forget('other');
    assert.deepEqual([(await s.service.get()).other, (await s.service.get()).keySaved], [null, false]);
    // A key from before this, beside this computer's address: it counts as the Mera News key until forgotten.
    fs.writeFileSync(s.paths.secretsFile, JSON.stringify({ dataApiKey: K1 }), { mode: 0o600 });
    assert.equal((await s.service.get()).keySaved, true);
    await s.service.forget('mera');
    assert.equal((await s.service.get()).keySaved, false);
  } finally {
    s.close();
  }
});

test('with the key set by the AI app, no key is saved and only the Mera News address is written', async () => {
  const s = net({}, { start: { dataServer: { url: D } }, secrets: { dataApiKey: DKEY }, keyFromEnv: true });
  try {
    await assert.rejects(s.service.set({ kind: 'mera', apiKey: K1 }), code('key_from_app'));
    await assert.rejects(s.service.set({ kind: 'other', url: D, apiKey: DKEY }), code('key_from_app'));
    assert.deepEqual(await s.service.set({ kind: 'mera' }), { set: true });
    assert.deepEqual([s.url(), s.secrets().dataApiKey, s.sent.length], [MERA, undefined, 0]);
    assert.equal(JSON.parse(s.secrets().otherServer).apiKey, DKEY);
  } finally {
    s.close();
  }
});

test('a key of the reader\'s own server on this computer is never taken for a Mera key', async () => {
  const s = await setup({ dataServer: { url: 'http://localhost:9' } });
  try {
    fs.writeFileSync(s.paths.secretsFile, JSON.stringify({ dataApiKey: 'key-of-my-own-server' }));
    const got = await s.service.get();
    assert.deepEqual([got.keySaved, got.other?.host], [false, 'localhost:9']);
    await assert.rejects(s.service.set({ kind: 'mera' }), (e: any) => e.code === 'no_saved_key', 'it is not sent to Mera News');
  } finally {
    await s.close();
  }
});

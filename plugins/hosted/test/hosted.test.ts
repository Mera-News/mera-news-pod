// The whole server through its one entry, with fakes only for the news API and Claude's published client document.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { createHosted, type HostedConfig } from '../src/app';
import { createServer } from '../src/server';

const ORIGIN = 'https://mcp.example';
const NEWS = 'https://news.example/graphql';
const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const CLAUDE_CODE = 'https://claude.ai/oauth/claude-code-client-metadata';
const BACK = 'https://claude.ai/api/mcp/auth_callback';
const KEY = `mera_dk_live_${'k'.repeat(43)}`;
// The key of a test server can hold base64's other characters.
const TEST_KEY = `${'t'.repeat(40)}+/=`;

const article = (i: number) => ({
  _id: `a${i}`,
  title: `Kop ${i}`,
  title_en: `Headline ${i}`,
  description: 'ARTICLE TEXT',
  image_url: 'https://img.example/1.jpg',
  article_url: `https://paper.example/${i}`,
  pubDate: '2026-01-01T10:00:00.000Z',
  original_language_code: 'nl',
  language_code: 'nl',
  publication_name: 'De Krant',
  publicationSource: { publication_name: 'De Krant' },
});

function setup(over: Partial<HostedConfig> = {}) {
  const seen: { url: string; key: string | null; edge: string | null; op: string; variables: any }[] = [];
  const state = { now: Date.UTC(2026, 0, 1), keys: new Set([KEY, TEST_KEY]), limited: false, down: false };
  const fake = (async (input: any, init: any) => {
    const url = String(input);
    if (url === CLAUDE || url === CLAUDE_CODE)
      return Response.json({ client_id: url, redirect_uris: url === CLAUDE ? [BACK] : ['http://localhost/callback', 'http://127.0.0.1/callback'] });
    assert.equal(url, NEWS, 'nothing else is ever called');
    if (state.down) throw new Error('down');
    const headers = new Headers(init.headers);
    const { operationName, variables } = JSON.parse(init.body);
    seen.push({ url, key: headers.get('x-api-key'), edge: headers.get('x-mera-edge'), op: operationName, variables });
    const refuse = (code: string) => Response.json({ errors: [{ message: 'no', extensions: { code } }] });
    if (!state.keys.has(headers.get('x-api-key') ?? '')) return refuse('UNAUTHENTICATED');
    if (state.limited) return refuse('TOO_MANY_REQUESTS');
    const page = Array.from({ length: Math.min(variables.first ?? 0, 5) }, (_, i) => article(i));
    const data: Record<string, object> = {
      GetArticlesForTopicsByIds: { articlesForTopicsByIds: { articles: (variables.articleIds ?? []).map((id: string) => article(Number(id.slice(1)))) } },
      SearchNews: { searchNewsPage: { hits: [{ _id: 'a1' }, { _id: 'a2' }], nextCursor: null } },
      ClusterMembershipsForArticles: { clusterMembershipsForArticles: [] },
      GetArticlesForCountry: { articlesForCountry: { articles: page, itemCursors: page.map((a) => a._id), pageInfo: { endCursor: 'c1', hasNextPage: true } } },
      GetTopHeadlinesForCountry: { topHeadlinesForCountry: { headlines: page.map((a) => ({ clusterSize: 4, publisherCount: 3, cursor: a._id, article: a })), pageInfo: { endCursor: 'c1', hasNextPage: false } } },
      GetNewsClusterForArticle: { newsClusterForArticle: { clusterSize: 5, articles: { articles: page, pageInfo: { endCursor: 'c1', hasNextPage: false } } } },
    };
    return Response.json({ data: data[operationName] });
  }) as typeof fetch;
  const handle = createHosted({ origin: ORIGIN, newsUrl: NEWS, secret: 's'.repeat(32), edgeToken: 'edge', fetch: fake, now: () => state.now, ...over });
  return { handle, seen, state };
}
type Setup = ReturnType<typeof setup>;

const verifier = randomBytes(32).toString('base64url');
const request = (over: Record<string, string> = {}) =>
  new URLSearchParams({ response_type: 'code', client_id: CLAUDE, redirect_uri: BACK, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state: 'xyz', resource: `${ORIGIN}/mcp`, ...over });
const form = (path: string, body: URLSearchParams) => new Request(ORIGIN + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
const paste = (s: Setup, key: string, over = {}) => s.handle(form('/authorize', request({ key, ...over })));
const exchange = (s: Setup, code: string, over = {}) =>
  s.handle(form('/token', new URLSearchParams({ grant_type: 'authorization_code', client_id: CLAUDE, redirect_uri: BACK, code, code_verifier: verifier, ...over })));
const refresh = (s: Setup, refresh_token: string) => s.handle(form('/token', new URLSearchParams({ grant_type: 'refresh_token', client_id: CLAUDE, refresh_token })));

async function signIn(s: Setup) {
  const back = await paste(s, KEY);
  assert.equal(back.status, 303);
  const code = new URL(back.headers.get('location')!).searchParams.get('code')!;
  const res = await exchange(s, code);
  assert.equal(res.status, 200);
  return (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
}
async function connect(s: Setup, token: string) {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), { fetch: (u, i) => s.handle(new Request(u, i)), requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  return client;
}
const textOf = (r: any) => JSON.parse(r.content[0].text);

test('Claude finds the sign-in from a 401, and the documents agree with each other', async () => {
  const s = setup();
  const res = await s.handle(new Request(`${ORIGIN}/mcp`, { method: 'POST', body: '{}' }));
  assert.equal(res.status, 401);
  const doc = /resource_metadata="([^"]+)"/.exec(res.headers.get('www-authenticate')!)![1];
  const resource: any = await (await s.handle(new Request(doc))).json();
  assert.equal(resource.resource, `${ORIGIN}/mcp`);
  const server: any = await (await s.handle(new Request(`${resource.authorization_servers[0]}/.well-known/oauth-authorization-server`))).json();
  assert.equal(server.issuer, ORIGIN);
  assert.equal(server.client_id_metadata_document_supported, true);
  assert.deepEqual(server.token_endpoint_auth_methods_supported, ['none']);
  assert.deepEqual(server.code_challenge_methods_supported, ['S256']);
});

test('a pasted key signs in, and the key is never readable in an address, a page or a token', async () => {
  const s = setup();
  const page = await s.handle(new Request(`${ORIGIN}/authorize?${request()}`));
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
  const body = await page.text();
  assert.match(body, /claude\.ai/);
  assert.match(body, /https:\/\/mera\.news\/en\/api-key/);
  assert.doesNotMatch(body, /<script|—/);

  const back = await paste(s, ` ${KEY} `);
  const to = new URL(back.headers.get('location')!);
  assert.equal(to.origin + to.pathname, BACK);
  assert.equal(to.searchParams.get('state'), 'xyz');
  const code = to.searchParams.get('code')!;
  const tokens = await (await exchange(s, code)).json() as Record<string, string>;
  for (const t of [code, tokens.access_token, tokens.refresh_token]) {
    assert.ok(!t.includes('mera_dk_'));
    assert.ok(!Buffer.from(t, 'base64url').toString('latin1').includes('mera_dk_'));
  }
});

test('a wrong key shows the page again without the key in it, and a news API that is down says so', async () => {
  const s = setup();
  const wrong = await paste(s, `mera_dk_live_${'w'.repeat(43)}`);
  assert.equal(wrong.status, 400);
  const body = await wrong.text();
  assert.match(body, /did not work/);
  assert.ok(!body.includes('wwww'));
  assert.equal((await paste(s, 'short')).status, 400);
  s.state.down = true;
  assert.equal((await paste(s, KEY)).status, 503);
  s.state.down = false;
  s.state.limited = true;
  assert.equal((await paste(s, KEY)).status, 303, 'a key over its limit still connects');
});

test('only a key made for a person is asked about, unless the server is told to take a test key', async () => {
  const s = setup();
  for (const key of [TEST_KEY, `mera_dk_test_${'k'.repeat(43)}`, `${KEY}k`, KEY.slice(0, -1), `${KEY.slice(0, -1)}+`]) assert.equal((await paste(s, key)).status, 400, key);
  assert.equal(s.seen.length, 0, 'the news API was not asked');
  assert.equal((await paste(setup({ anyKey: true }), TEST_KEY)).status, 303);
});

test('only Claude may sign in, and only to its own addresses', async () => {
  const s = setup();
  const refused: Record<string, string>[] = [
    { client_id: 'https://evil.example/oauth/x' },
    { client_id: 'https://claude.ai.evil.example/oauth/x' },
    { client_id: 'https://claude.ai/share/x' },
    { redirect_uri: 'https://evil.example/cb' },
    { redirect_uri: `${BACK}?x=1` },
    { client_id: CLAUDE_CODE, redirect_uri: 'http://localhost.evil.example:3118/callback' },
    { client_id: CLAUDE_CODE, redirect_uri: 'http://user@localhost:3118/callback' },
    { code_challenge_method: 'plain' },
    { code_challenge: '' },
    { response_type: 'token' },
    { resource: 'https://other.example/mcp' },
  ];
  for (const over of refused) {
    const res = await paste(s, KEY, over);
    assert.equal(res.status, 400, JSON.stringify(over));
    assert.equal(res.headers.get('location'), null);
  }
  assert.equal(s.seen.length, 0, 'the key was sent nowhere');
  const code = await paste(s, KEY, { client_id: CLAUDE_CODE, redirect_uri: 'http://localhost:3118/callback' });
  assert.match(code.headers.get('location')!, /^http:\/\/localhost:3118\/callback\?code=/);
});

test('a code works for a minute, for its own client, address and verifier', async () => {
  const s = setup();
  const code = new URL((await paste(s, KEY)).headers.get('location')!).searchParams.get('code')!;
  for (const over of [{ client_id: CLAUDE_CODE }, { redirect_uri: 'http://localhost/callback' }, { code_verifier: 'x' }, { code: code.slice(0, -2) }, { code: '' }]) {
    const res = await exchange(s, code, over);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'invalid_grant' });
  }
  assert.equal((await exchange(s, code)).status, 200);
  s.state.now += 61_000;
  assert.equal((await exchange(s, code)).status, 400);
});

test('tokens run out, refresh, never stand in for each other, and end when the key is turned off', async () => {
  const s = setup();
  const t = await signIn(s);
  const status = (token: string) => s.handle(new Request(`${ORIGIN}/mcp`, { method: 'GET', headers: { authorization: `Bearer ${token}` } })).then((r) => r.status);
  assert.equal(await status(t.access_token), 405);
  assert.equal(await status(t.refresh_token), 401);
  assert.equal((await refresh(s, t.access_token)).status, 400);
  s.state.now += t.expires_in * 1000;
  assert.equal(await status(t.access_token), 401);
  const next: any = await (await refresh(s, t.refresh_token)).json();
  assert.equal(await status(next.access_token), 405);
  assert.notEqual(next.refresh_token, t.refresh_token);
  s.state.down = true;
  assert.equal((await refresh(s, next.refresh_token)).status, 503, 'an outage never signs anyone out');
  s.state.down = false;
  s.state.keys.clear();
  const off = await refresh(s, next.refresh_token);
  assert.equal(off.status, 400);
  assert.deepEqual(await off.json(), { error: 'invalid_grant' });
});

test('a connection in use ends 180 days after the sign-in, and refreshing does not move that day', async () => {
  const s = setup();
  const day = 24 * 3600 * 1000;
  let t: any = await signIn(s);
  for (const days of [60, 60, 59.99]) {
    s.state.now += days * day;
    const res = await refresh(s, t.refresh_token);
    assert.equal(res.status, 200);
    t = await res.json();
  }
  assert.equal(t.expires_in, 864, 'the last access token ends with the connection');
  s.state.now += 0.02 * day;
  const over = await refresh(s, t.refresh_token);
  assert.equal(over.status, 400);
  assert.deepEqual(await over.json(), { error: 'invalid_grant' });
});

test('three read-only tools with titles, and instructions that fit', async () => {
  const s = setup();
  const client = await connect(s, (await signIn(s)).access_token);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['latest_news', 'search_news', 'top_stories']);
  for (const t of tools) {
    assert.ok(t.title && t.annotations?.title);
    assert.equal(t.annotations?.readOnlyHint, true);
    assert.equal(t.annotations?.destructiveHint, false);
    assert.doesNotMatch(t.description!, /—|summar|web search|image/i);
  }
  const text = client.getInstructions()!;
  assert.ok(text.length < 4096, String(text.length));
  assert.doesNotMatch(text, /—/);
});

test('every story has its headline, publisher, time, language and link, and no text or picture', async () => {
  const s = setup();
  const client = await connect(s, (await signIn(s)).access_token);
  const calls: [string, object, string][] = [
    ['top_stories', { country: 'NLD', limit: 5 }, 'stories'],
    ['top_stories', { story: 'a1', limit: 5 }, 'reports'],
    ['latest_news', { limit: 5 }, 'results'],
    ['search_news', { query: 'cycling Utrecht' }, 'results'],
  ];
  for (const [name, args, list] of calls) {
    const out = textOf(await client.callTool({ name, arguments: args as Record<string, unknown> }));
    assert.ok(out[list].length > 1, name);
    for (const r of out[list]) {
      for (const f of ['title', 'publisher', 'publishedAt', 'language', 'link']) assert.ok(r[f], `${name} ${f}`);
      assert.equal(r.show, undefined);
    }
    assert.doesNotMatch(JSON.stringify(out), /ARTICLE TEXT|img\.example|show line/);
  }
  assert.ok(s.seen.every((c) => c.key === KEY && c.edge === 'edge'));
});

test('a report in one story has its id and English headline, so a page can keep a like and read it out', async () => {
  const s = setup();
  const client = await connect(s, (await signIn(s)).access_token);
  const { reports } = textOf(await client.callTool({ name: 'top_stories', arguments: { story: 'a1', limit: 2 } }));
  assert.deepEqual(reports.map((r: any) => [r.id, r.title_en]), [['a0', 'Headline 0'], ['a1', 'Headline 1']]);
});

test('paging goes on from nextCursor', async () => {
  const s = setup();
  const client = await connect(s, (await signIn(s)).access_token);
  const first = textOf(await client.callTool({ name: 'latest_news', arguments: { limit: 8 } }));
  assert.equal(first.remaining, 3);
  await client.callTool({ name: 'latest_news', arguments: { limit: 8, after: first.nextCursor } });
  assert.deepEqual(s.seen.filter((c) => c.op === 'GetArticlesForCountry').map((c) => [c.variables.first, c.variables.after]), [[8, null], [3, 'c1']]);
});

test('a used-up limit, bad input and an outage each say what to do', async () => {
  const s = setup();
  const client = await connect(s, (await signIn(s)).access_token);
  const ask = async (args = {}) => {
    const r: any = await client.callTool({ name: 'search_news', arguments: { query: 'x', ...args } });
    assert.equal(r.isError, true);
    return textOf(r);
  };
  assert.equal((await ask({ limit: 0 })).code, 'bad_input');
  s.state.limited = true;
  const used = await ask();
  assert.equal(used.code, 'limit_reached');
  assert.match(used.next, /midnight UTC/);
  s.state.limited = false;
  s.state.down = true;
  assert.equal((await ask()).code, 'news_unavailable');
});

test('a key turned off during a session answers 401, so Claude asks to connect again', async () => {
  const s = setup();
  const { access_token } = await signIn(s);
  s.state.keys.clear();
  const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'latest_news', arguments: {} } };
  const res = await s.handle(new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(call) }));
  assert.equal(res.status, 401);
  assert.match(res.headers.get('www-authenticate')!, /invalid_token/);
});

test('nothing is ever logged, and a body that is too large or a batch is refused', async (t) => {
  const logs: unknown[] = [];
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) t.mock.method(console, m, (...a: unknown[]) => void logs.push(a));
  const s = setup();
  const { access_token } = await signIn(s);
  const client = await connect(s, access_token);
  await client.callTool({ name: 'search_news', arguments: { query: 'a private search' } });
  s.state.down = true;
  await client.callTool({ name: 'search_news', arguments: { query: 'a private search' } });
  assert.deepEqual(logs, []);
  const big = await s.handle(new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${access_token}` }, body: 'x'.repeat(70_000) }));
  assert.equal(big.status, 413);
  const batch = await s.handle(new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' }, body: '[]' }));
  assert.equal(batch.status, 400, 'a batch would hide many calls behind one request');
});

test('the Node server turns away a body over 64 KB before the app sees it', async () => {
  const sizes: number[] = [];
  const server = createServer(async (req) => {
    sizes.push((await req.text()).length);
    return new Response('ok');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const { port } = server.address() as { port: number };
    const send = (n: number) => fetch(`http://127.0.0.1:${port}/token`, { method: 'POST', body: 'x'.repeat(n) }).then((r) => r.status);
    assert.equal(await send(64 * 1024), 200);
    assert.equal(await send(64 * 1024 + 1), 413);
    assert.deepEqual(sizes, [64 * 1024]);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

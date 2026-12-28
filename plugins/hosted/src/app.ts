// The hosted Mera News MCP server. Stateless: a signed-in person's news key travels only inside their
// own encrypted token, and is sent on to the news API as x-api-key. Nothing is stored, and no request,
// search, place, key or token is ever logged.
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { createHash } from 'node:crypto';
import { advertise, newsSchemas, registerNewsTools, saysCode, type Graphql } from '../../mcp/src/news-tools';
import { fail } from '../../mcp/src/reply';
import { errorPage, signInPage } from './page';
import { createSealer } from './seal';
import { descriptions, instructions, titles } from './text';

export interface HostedConfig {
  /** This server's public address, such as https://mcp.mera.news, with no path. */
  origin: string;
  /** The news API's GraphQL address. */
  newsUrl: string;
  /** At least 32 bytes. Changing it signs everybody out. */
  secret: string;
  /** Sent to the news API on every call, so the edge can tell this server's calls from a flood. */
  edgeToken?: string;
  /** Takes any key instead of only a person's own, for a test server whose news API has one shared key. */
  anyKey?: boolean;
  fetch?: typeof fetch;
  now?: () => number;
}

const CODE_SECONDS = 60;
const ACCESS_SECONDS = 3600;
// Renewed at every refresh, so only a connection left unused this long has to sign in again.
const REFRESH_SECONDS = 90 * 24 * 3600;
// Counted from the sign-in, however often the connection is used.
const SIGN_IN_SECONDS = 180 * 24 * 3600;
export const MAX_BODY = 64 * 1024;
const TIMEOUT_MS = 20_000;

/** Claude names itself by the address of a document it publishes; no other app may sign in. */
const CLIENT_HOST = 'claude.ai';
const CLIENT_DOC_MS = 3600_000;
const PERSON_KEY = /^mera_dk_live_[\w-]{43}$/;
const ANY_KEY = /^[!-~]{20,200}$/;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

interface Code {
  key: string;
  client: string;
  redirect: string;
  challenge: string;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const oauthError = (error: string, status = 400) => json(status, { error });

const html = (status: number, body: string) =>
  new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      // No form-action: Chrome applies it to every redirect after the form, and where Claude goes next is Claude's to change.
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    },
  });

/** The body as text, or null when it is over the limit. */
async function readBody(req: Request): Promise<string | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (req.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Every byte counts as a third of a token: close for scripts such as Hindi, generous for English.
const estimate = (text: string) => Math.ceil(Buffer.byteLength(text) / 3);

export function createHosted(config: HostedConfig): (req: Request) => Promise<Response> {
  const { origin, newsUrl, edgeToken } = config;
  const resource = `${origin}/mcp`;
  const now = config.now ?? Date.now;
  const call: typeof fetch = (input, init) => (config.fetch ?? fetch)(input, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
  const { seal, open } = createSealer(config.secret, now);

  const news = (key: string): Graphql => async (body) => {
    const res = await call(newsUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, ...(edgeToken ? { 'x-mera-edge': edgeToken } : {}) },
      body: JSON.stringify(body),
    });
    return res.json();
  };

  /** Whether the news API takes this key. A key over its daily limit is still a good key. */
  async function checkKey(key: string): Promise<'good' | 'refused' | 'unknown'> {
    if (!(config.anyKey ? ANY_KEY : PERSON_KEY).test(key)) return 'refused';
    try {
      const query = 'query GetArticlesForTopicsByIds($articleIds: [ID!]!) { articlesForTopicsByIds(articleIds: $articleIds) { articles { _id } } }';
      const reply = (await news(key)({ operationName: 'GetArticlesForTopicsByIds', query, variables: { articleIds: [] } })) as { data?: unknown; errors?: { extensions?: { code?: string } }[] };
      const code = reply.errors?.[0]?.extensions?.code;
      if (code === 'UNAUTHENTICATED') return 'refused';
      return code === undefined ? (reply.data ? 'good' : 'unknown') : code === 'TOO_MANY_REQUESTS' ? 'good' : 'unknown';
    } catch {
      return 'unknown';
    }
  }

  // ---- the sign-in

  const clientDocs = new Map<string, { redirects: string[]; at: number }>();
  async function redirectsOf(clientId: string): Promise<string[] | null> {
    const held = clientDocs.get(clientId);
    if (held && now() - held.at < CLIENT_DOC_MS) return held.redirects;
    try {
      const res = await call(clientId, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
      const doc = (await res.json()) as { client_id?: string; redirect_uris?: unknown };
      if (!res.ok || doc.client_id !== clientId || !Array.isArray(doc.redirect_uris)) return held?.redirects ?? null;
      const redirects = doc.redirect_uris.filter((u): u is string => typeof u === 'string');
      if (clientDocs.size > 20) clientDocs.clear();
      clientDocs.set(clientId, { redirects, at: now() });
      return redirects;
    } catch {
      return held?.redirects ?? null;
    }
  }

  /** Loopback addresses match on any port, as RFC 8252 asks; every other address must match exactly. */
  function sameRedirect(asked: string, listed: string): boolean {
    if (asked === listed) return true;
    const a = URL.parse(asked);
    const l = URL.parse(listed);
    return !!a && !!l && a.protocol === 'http:' && l.protocol === 'http:' && LOOPBACK.has(l.hostname) && a.hostname === l.hostname && a.pathname === l.pathname && !a.search && !a.hash && !a.username && !a.password;
  }

  /** The checked request, or the reason this page cannot go on. Nothing is sent to an unchecked address. */
  async function checkAuthorize(p: URLSearchParams): Promise<{ client: string; redirect: URL; redirectRaw: string; challenge: string; state: string } | string> {
    const client = p.get('client_id') ?? '';
    const id = URL.parse(client);
    if (!id || id.protocol !== 'https:' || id.host !== CLIENT_HOST || !id.pathname.startsWith('/oauth/') || id.search || id.hash) return 'Only Claude can connect here. Add Mera News from the connector settings in Claude.';
    const redirects = await redirectsOf(client);
    if (!redirects) return 'Claude could not be checked just now. Go back to Claude and try again.';
    const redirectRaw = p.get('redirect_uri') ?? '';
    const redirect = URL.parse(redirectRaw);
    if (!redirect || !redirects.some((r) => sameRedirect(redirectRaw, r))) return 'The address to go back to is not one of Claude\'s. Go back to Claude and try again.';
    const challenge = p.get('code_challenge') ?? '';
    const asked = p.get('resource');
    if (p.get('response_type') !== 'code' || p.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(challenge) || (asked && asked !== resource && asked !== origin)) return 'The sign-in request is not complete. Go back to Claude and try again.';
    return { client, redirect, redirectRaw, challenge, state: p.get('state') ?? '' };
  }

  async function authorize(req: Request, url: URL): Promise<Response> {
    let p = url.searchParams;
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (body === null) return html(413, errorPage('The request is too large.'));
      p = new URLSearchParams(body);
    }
    const ok = await checkAuthorize(p);
    if (typeof ok === 'string') return html(400, errorPage(ok));
    const fields = Object.fromEntries(['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'resource'].flatMap((k) => (p.has(k) ? [[k, p.get(k)!]] : [])));
    const page = (status: number, error?: string) => html(status, signInPage(fields, ok.redirect.hostname, error));
    if (req.method !== 'POST') return page(200);
    const key = (p.get('key') ?? '').trim();
    const state = await checkKey(key);
    if (state === 'refused') return page(400, 'That key did not work. Check that you pasted all of it.');
    if (state === 'unknown') return page(503, 'Mera News did not answer. Try again in a minute.');
    const back = new URL(ok.redirect);
    back.searchParams.set('code', seal('code', { key, client: ok.client, redirect: ok.redirectRaw, challenge: ok.challenge } satisfies Code, CODE_SECONDS));
    if (ok.state) back.searchParams.set('state', ok.state);
    back.searchParams.set('iss', origin);
    return new Response(null, { status: 303, headers: { location: back.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  }

  async function token(req: Request): Promise<Response> {
    const body = await readBody(req);
    if (body === null) return oauthError('invalid_request', 413);
    const p = new URLSearchParams(body);
    const client = p.get('client_id') ?? '';
    const grant = p.get('grant_type');
    let key: string;
    let since = now();
    if (grant === 'authorization_code') {
      const code = open<Code>('code', p.get('code') ?? '');
      const challenge = createHash('sha256').update(p.get('code_verifier') ?? '').digest('base64url');
      if (!code || code.client !== client || code.redirect !== p.get('redirect_uri') || code.challenge !== challenge) return oauthError('invalid_grant');
      key = code.key;
    } else if (grant === 'refresh_token') {
      const held = open<{ key: string; client: string; since?: number }>('refresh', p.get('refresh_token') ?? '');
      if (!held || held.client !== client) return oauthError('invalid_grant');
      // The one place a disabled key ends the connection: Claude then asks the person to connect again.
      const state = await checkKey(held.key);
      if (state === 'refused') return oauthError('invalid_grant');
      if (state === 'unknown') return oauthError('temporarily_unavailable', 503);
      key = held.key;
      since = held.since ?? since;
    } else return oauthError('unsupported_grant_type');
    const left = Math.floor((since - now()) / 1000) + SIGN_IN_SECONDS;
    const access = Math.min(ACCESS_SECONDS, left);
    return json(200, {
      access_token: seal('access', { key }, access),
      token_type: 'Bearer',
      expires_in: access,
      // shortcut: with nothing stored, an older refresh token works until it runs out; keep a store if one must die at once.
      refresh_token: seal('refresh', { key, client, since }, Math.min(REFRESH_SECONDS, left)),
      scope: 'news',
    });
  }

  // ---- the tools

  const handler = createMcpHandler(
    ({ authInfo }) => {
      const server = new McpServer({ name: 'mera-news', title: 'Mera News', version: '0.1.0', websiteUrl: 'https://mera.news' }, { instructions });
      const { key, refused } = authInfo!.extra as { key: string; refused: () => void };
      const graphql: Graphql = async (body) => {
        const reply = (await news(key)(body)) as { errors?: { extensions?: { code?: string } }[] };
        if (reply.errors?.some((e) => e.extensions?.code === 'UNAUTHENTICATED')) refused();
        return reply;
      };
      registerNewsTools(
        (name, run) =>
          server.registerTool(name, { title: titles[name], description: descriptions[name], inputSchema: advertise(newsSchemas[name]), annotations: { title: titles[name], readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } }, async (raw: unknown) => {
            const parsed = newsSchemas[name].safeParse(raw);
            if (!parsed.success) {
              const field = parsed.error.issues[0]?.path.join('.') || 'input';
              return fail('bad_input', `The field "${field}" is not valid for ${name}.`, `correct "${field}" and call ${name} again`);
            }
            try {
              return await run(parsed.data as never);
            } catch (e) {
              return saysCode(e) ? fail(e.code, e.message, e.next) : fail('failed', 'Mera News could not do that.', 'try again in a minute');
            }
          }),
        { graphql, estimate, old: new Set(), lean: true, fixes: { limit: 'tell the person the count starts again at midnight UTC, keep showing the stories already fetched, and do not try again before then', key: 'ask the person to reconnect Mera News in the connector settings of Claude', unavailable: 'try again in a minute' } },
      );
      return server;
    },
    { legacy: 'stateless', maxSubscriptions: 0, maxRequestBodySize: MAX_BODY, onerror: () => {} },
  );

  const challenge = (tokenSent: boolean) =>
    new Response(null, {
      status: 401,
      headers: { 'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="news"${tokenSent ? ', error="invalid_token"' : ''}` },
    });

  async function mcp(req: Request): Promise<Response> {
    const given = /^Bearer (\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
    const held = given ? open<{ key: string }>('access', given) : null;
    if (!held) return challenge(!!given);
    // Tools never change and nothing is pushed, so there is no stream to open.
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
    const body = await readBody(req);
    if (body === null) return new Response(null, { status: 413 });
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(body);
    } catch {
      return json(400, { jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null });
    }
    // A batch would hide many calls behind one request; Claude sends none.
    if (Array.isArray(parsedBody)) return json(400, { jsonrpc: '2.0', error: { code: -32600, message: 'Batches are not supported' }, id: null });
    let refused = false;
    const extra = { key: held.key, refused: () => void (refused = true) };
    const res = await handler.fetch(new Request(req.url, { method: 'POST', headers: req.headers, body }), { parsedBody, authInfo: { token: '', clientId: '', scopes: ['news'], extra } });
    if ((parsedBody as { method?: string })?.method !== 'tools/call') return res;
    // A key turned off since the sign-in: a 401 makes Claude refresh, which is refused, so it asks to connect again.
    const text = await res.text();
    return refused ? challenge(true) : new Response(text, { status: res.status, headers: res.headers });
  }

  const metadata = {
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: `${origin}/token`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    scopes_supported: ['news'],
    service_documentation: 'https://mera.news/self-host',
  };
  const resourceMetadata = { resource, authorization_servers: [origin], bearer_methods_supported: ['header'], scopes_supported: ['news'], resource_name: 'Mera News' };

  return async (req) => {
    const url = new URL(req.url);
    const get = req.method === 'GET' || req.method === 'HEAD';
    switch (url.pathname) {
      case '/mcp':
        return mcp(req);
      case '/authorize':
        return get || req.method === 'POST' ? authorize(req, url) : new Response(null, { status: 405 });
      case '/token':
        return req.method === 'POST' ? token(req) : new Response(null, { status: 405 });
      case '/.well-known/oauth-authorization-server':
        return json(200, metadata);
      case '/.well-known/oauth-protected-resource':
      case '/.well-known/oauth-protected-resource/mcp':
        return json(200, resourceMetadata);
      case '/health':
        return new Response('ok');
      default:
        return new Response(null, { status: 404 });
    }
  };
}

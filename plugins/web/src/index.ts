// The Mera News website, served by the pod on 127.0.0.1 only. A one-time link from the person's
// assistant (or `mera-news-pod-web link`) lets one browser in. Nothing here may
// stop the pod: the mcp tools run in the same process, so a failure is logged and the site answers 503.
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { PluginContext, PluginModule, PodPlugin } from 'mera-news-pod/plugin-api';
import { hostAllowed, originAllowed } from './guard';
import { ADDRESS_FILE, checkCode, LINK_KEY_FILE, readPrivate } from './link';
import { appHome, controlRequest, supervised } from './app-home';
import { NewsError, textOf } from './args';
import { createArticle } from './article';
import { createChanges } from './changes';
import { createEvents } from './events';
import { createExplore } from './explore';
import { createFacts } from './facts';
import { createFeed } from './feed';
import { createFeedback } from './feedback';
import { createLibrary } from './library';
import { createPublications } from './publications';
import { createSettings } from './settings';
import { createFollowed } from './followed';
import { createOnboarding } from './onboarding';
import { createCountries } from './news';
import { createAgent } from './agent';
import { createChat } from './chat';
import { createFirstRun } from './first-run';
import { createLauncher } from './launcher';
import { createNewsHealth } from './news-health';
import { createNewsSource } from './news-source';
import { createSources } from './sources';
import { loadSite, type SiteFile } from './site';
import { createYou } from './you';
import type { StatusReply } from './reply-types';
import { createKeepRunning, systemDeps } from './keep-running';

export const podApi = 2 as const;
export const name = 'web';

const DEFAULT_PORT = 8790;
const MAX_BODY = 64 * 1024;
export const MAX_SESSIONS = 20;
export const SESSION_IDLE_MS = 30 * 86_400_000;
/** Session digests to last use, so an open tab stays signed in when the pod restarts (an update does). */
export const SESSIONS_FILE = 'sessions.json';
/** How stale a saved last use may get: a crash loses at most this much of a session's idle time. */
const SAVE_EVERY_MS = 60_000;

const COMMON = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};

/** Where the export is: beside the bundled plugin file, or in this package after its build. */
const siteDirs = () => [path.join(__dirname, 'web'), path.join(__dirname, '..', 'site', 'out')];

const digest = (s: string) => createHash('sha256').update(s).digest('hex');

function writePrivate(file: string, text: string) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  // A new file renamed into place: never written through a link left there, and a failed write leaves the old file whole.
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
    chmodSync(tmp, 0o600);
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** Runs a cleanup that must never stop the pod. */
const quietly = (fn: () => void) => {
  try {
    fn();
  } catch {
    // nothing to do: the next start or stop tries again
  }
};

/** The port is kept once chosen, so a bookmark keeps working. */
export const PORT_FILE = 'port.json';
/** Files an older version wrote for phone access: the port is read from the first once, then all go. */
const OLD_REMOTE_FILES = ['remote.json', 'devices.json', 'pairing.json'];

/** True when a forwarder (a tunnel) put this request through. */
const forwarded = (h: http.IncomingHttpHeaders) => ['forwarded', 'x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host'].some((k) => h[k] !== undefined);

class HttpError extends Error {
  constructor(public status: number) {
    super(String(status));
  }
}

function readBody(req: http.IncomingMessage): Promise<string> {
  if (Number(req.headers['content-length'] ?? 0) > MAX_BODY) return Promise.reject(new HttpError(413));
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        req.removeAllListeners('data');
        reject(new HttpError(413));
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** The kept port from port.json, or from an older remote.json (which nests it under "port"). */
function readKeptPort(file: string): { configured: number; port: number } | undefined {
  try {
    const j = JSON.parse(readFileSync(file, 'utf8')) as { configured?: unknown; port?: unknown };
    const p = (j.port && typeof j.port === 'object' ? j.port : j) as { configured?: unknown; port?: unknown };
    return Number.isInteger(p.configured) && Number.isInteger(p.port) ? (p as { configured: number; port: number }) : undefined;
  } catch {
    return undefined;
  }
}

export const createPlugin: PluginModule['createPlugin'] = (ctx: PluginContext): PodPlugin => {
  const raw = (ctx.config && typeof ctx.config === 'object' ? (ctx.config as Record<string, unknown>).port : undefined) ?? DEFAULT_PORT;
  const valid = typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 65535;
  if (!valid) ctx.log.warn(`The web plugin's "port" is not a whole number from 0 to 65535, so it uses ${DEFAULT_PORT}.`);
  const configured = valid ? raw : DEFAULT_PORT;
  const addressFile = path.join(ctx.dataDir, ADDRESS_FILE);
  const keyFile = path.join(ctx.dataDir, LINK_KEY_FILE);
  const sessionsFile = path.join(ctx.dataDir, SESSIONS_FILE);
  const portFile = path.join(ctx.dataDir, PORT_FILE);

  let server: http.Server | undefined;
  let port = configured;
  let files: Map<string, SiteFile> | undefined;
  let key = '';
  /** Session digest to last use, oldest first. */
  const sessions = new Map<string, number>();
  /** Spent code ids to their expiry. */
  const spent = new Map<string, number>();
  let savedAt = 0;

  // Only digests are written, never a session itself; a file that cannot be read starts with none.
  function loadSessions() {
    sessions.clear();
    let saved: unknown;
    try {
      saved = JSON.parse(readPrivate(sessionsFile));
    } catch {
      return;
    }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
    const now = Date.now();
    const live = Object.entries(saved as Record<string, unknown>)
      .filter((e): e is [string, number] => /^[0-9a-f]{64}$/.test(e[0]) && Number.isFinite(e[1]) && now - (e[1] as number) <= SESSION_IDLE_MS)
      .sort((a, b) => a[1] - b[1])
      .slice(-MAX_SESSIONS);
    for (const [id, last] of live) sessions.set(id, Math.min(last, now));
  }

  function saveSessions() {
    savedAt = Date.now();
    quietly(() => writePrivate(sessionsFile, `${JSON.stringify(Object.fromEntries(sessions))}\n`));
  }

  const send = (res: http.ServerResponse, status: number, headers: Record<string, string> = {}, body?: Buffer | string) =>
    void res.writeHead(status, { ...COMMON, ...headers }).end(body);
  const json = (res: http.ServerResponse, status: number, body: unknown) =>
    send(res, status, { 'content-type': 'application/json', 'cache-control': 'no-store' }, JSON.stringify(body));

  const ownHost = (h: string | undefined) => hostAllowed(h, undefined) && h!.endsWith(`:${port}`);
  const ownOrigin = (o: string) => originAllowed(o, undefined) && o.endsWith(`:${port}`);

  function startSession(code: unknown): string | null {
    const now = Date.now();
    for (const [id, expires] of spent) if (expires <= now) spent.delete(id);
    const ok = key ? checkCode(key, code, now) : null;
    if (!ok || spent.has(ok.id)) return null;
    spent.set(ok.id, ok.expires);
    const session = randomBytes(32).toString('base64url');
    sessions.set(digest(session), now);
    // The cap keeps the newest: a link opened in one more tab ends the tab least recently used.
    while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value!);
    saveSessions();
    return session;
  }

  function sessionValid(header: string | undefined): boolean {
    const given = /^Bearer ([\w-]{1,100})$/.exec(header ?? '')?.[1];
    if (!given) return false;
    const id = digest(given);
    const last = sessions.get(id);
    if (last === undefined) return false;
    sessions.delete(id);
    if (Date.now() - last > SESSION_IDLE_MS) return false;
    sessions.set(id, Date.now());
    if (Date.now() - savedAt > SAVE_EVERY_MS) saveSessions();
    return true;
  }

  // The bundle's server.cjs sits beside this file; outside the bundle there is none, and the setting says so.
  const keepRunning = createKeepRunning(systemDeps(path.resolve(ctx.dataDir, '..', '..', '..'), path.join(__dirname, 'server.cjs')));

  const services = (ctx as Extract<PluginContext, { podApi: 2 }>).services;
  const countries = createCountries(services);
  const you = createYou(services, ctx.dataDir);
  const followed = createFollowed(services);
  const sources = createSources(services, ctx.dataDir);
  const onboarding = createOnboarding(services);
  const newsSource = createNewsSource(services);
  const newsHealth = createNewsHealth(services, ctx.dataDir);
  const agent = createAgent(ctx.dataDir, writePrivate);
  const chat = createChat(services);
  const launcher = createLauncher();
  const firstRun = createFirstRun(ctx.dataDir, writePrivate);
  /** The open streams: their session is checked only when they open, so signing out has to end them. */
  const following = new Set<http.ServerResponse>();
  /** What the launcher last said of an update. It closes its control server before it stops this pod, so that answer stands. */
  let update: object = {};
  // Every page's routes, one file each.
  const pages = [
    createFeed(services),
    createArticle(services),
    createFeedback(services),
    createFacts(services, ctx.dataDir),
    createChanges(services, ctx.dataDir),
    createExplore(services),
    createPublications(services),
    createLibrary(services),
    createSettings(services, { dataDir: ctx.dataDir, firstRun }),
  ];
  const routes: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    ...Object.assign({}, ...pages.map((p) => p.reads)),
    '/api/countries/': () => countries(),
    ...you.reads,
    ...followed.reads,
    ...onboarding.reads,
    ...sources.reads,
    ...newsSource.reads,
    ...newsHealth.reads,
    ...agent.reads,
    ...launcher.reads,
    async '/api/update/'() {
      const state = (await launcher.reads['/api/update/']()) as object;
      if (supervised()) update = await controlRequest(appHome(), 'GET', '/update').then((v) => v as object, () => update);
      return { ...state, ...update };
    },
    ...chat.reads,
    '/api/keep-running/': () => keepRunning.state(),
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    ...Object.assign({}, ...pages.map((p) => p.writes)),
    // Any change that can be taken back answers a token for this.
    '/api/undo/': (body) => services.undo.run(textOf(body.undo, 1, 100, 'This undo')),
    ...you.writes,
    ...followed.writes,
    ...onboarding.writes,
    ...sources.writes,
    ...newsSource.writes,
    ...newsHealth.writes,
    ...agent.writes,
    ...launcher.writes,
    ...firstRun.writes,
    ...chat.writes,
    async '/api/keep-running/'(body) {
      if (typeof body.on !== 'boolean') throw new NewsError('bad_input', 'Say whether Mera News keeps running.', 'Reload the page and try again.');
      const r = await (body.on ? keepRunning.turnOn() : keepRunning.turnOff());
      ctx.log.info(body.on ? 'Mera News now keeps running on its own.' : 'Mera News no longer keeps running on its own.');
      return r;
    },
    // A restart keeps open tabs signed in, so this is how every tab on this computer is signed out, this one too.
    async '/api/sign-out/'() {
      sessions.clear();
      saveSessions();
      for (const res of following) res.destroy();
      ctx.log.info('Every website tab on this computer was signed out.');
      return { signedOut: true };
    },
  };

  const streams: Record<string, (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>> = { ...chat.streams, ...createEvents(services).streams };

  /** The body as an object, or undefined once an error answer was sent. Never logged: it can hold a fact, a key or a code. */
  async function jsonBody(req: http.IncomingMessage, res: http.ServerResponse): Promise<Record<string, unknown> | undefined> {
    let body: unknown;
    try {
      body = JSON.parse(await readBody(req));
    } catch (e) {
      if (e instanceof HttpError) send(res, e.status, { connection: 'close' });
      else json(res, 400, { error: 'bad_input' });
      return undefined;
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      json(res, 400, { error: 'bad_input' });
      return undefined;
    }
    return body as Record<string, unknown>;
  }

  async function api(req: http.IncomingMessage, res: http.ServerResponse, pathname: string) {
    if (pathname === '/api/session/') {
      if (req.method !== 'POST') return send(res, 405, { allow: 'POST' });
      let code: unknown;
      try {
        code = (JSON.parse(await readBody(req)) as { code?: unknown })?.code;
      } catch (e) {
        if (e instanceof HttpError) return send(res, e.status, { connection: 'close' });
        return json(res, 400, { error: 'bad_input' });
      }
      const session = startSession(code);
      return session ? json(res, 200, { session }) : send(res, 401);
    }
    const read = Object.hasOwn(routes, pathname) ? routes[pathname] : undefined;
    const write = Object.hasOwn(writes, pathname) ? writes[pathname] : undefined;
    const stream = Object.hasOwn(streams, pathname) ? streams[pathname] : undefined;
    if (!read && !write && !stream) return send(res, 404);
    const allow = [(read || stream) && 'GET', write && 'POST'].filter(Boolean).join(', ');
    if ((req.method === 'POST' ? !write : !(read || stream)) || req.method === 'HEAD') return send(res, 405, { allow });
    if (!sessionValid(req.headers.authorization)) return send(res, 401, { 'www-authenticate': 'Bearer realm="mera-news-pod"' });
    try {
      if (stream) {
        // Answers line by line until the page goes; stop() closes every connection.
        for (const [k, v] of Object.entries(COMMON)) res.setHeader(k, v);
        following.add(res);
        res.once('close', () => following.delete(res));
        return await stream(req, res);
      }
      if (req.method === 'POST') {
        // The body is read only here, after the session.
        const body = await jsonBody(req, res);
        if (!body) return;
        return json(res, 200, await write!(body));
      }
      const reply = await read!(new URLSearchParams((req.url ?? '').split('?')[1] ?? ''));
      // A tab of the site before 0.4.26 runs its old code until it changes page, which loads this site whole.
      // Its pages go to /start/ on an unfinished step, and its /start/ goes home on a finished one.
      if (pathname === '/api/status/' && !req.headers['x-mera-site']) {
        const step = (reply as StatusReply).firstRun?.step === 'done' ? 'source' : 'done';
        return json(res, 200, { ...(reply as StatusReply), firstRun: { step } });
      }
      json(res, 200, reply);
    } catch (e) {
      const err = e as { code?: unknown; next?: unknown; message?: unknown };
      // The pod's own errors carry a code and a next step; show those as they are.
      if (typeof err.code === 'string' && typeof err.next === 'string') return json(res, 400, { error: err.code, message: err.message, next: err.next });
      ctx.log.error('A website request failed.');
      json(res, 500, { error: 'failed' });
    }
  }

  async function onRequest(req: http.IncomingMessage, res: http.ServerResponse) {
    // A forwarder or tunnel left running would otherwise bring its network in with Host 127.0.0.1.
    if (forwarded(req.headers) || !ownHost(req.headers.host)) return send(res, 403);
    const origin = req.headers.origin;
    // A browser always sends Origin on a POST, so a POST without one did not come from this page.
    if (origin === undefined ? req.method === 'POST' : !ownOrigin(origin)) return send(res, 403);
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST') return send(res, 405, { allow: 'GET, HEAD, POST' });
    const pathname = (req.url ?? '/').split('?')[0];
    const isApi = pathname.startsWith('/api/');
    if (req.method === 'POST') {
      if (!isApi) return send(res, 405, { allow: 'GET, HEAD' });
      if (!/^application\/json(;|$)/i.test(req.headers['content-type'] ?? '')) return send(res, 415);
    }
    // The API needs no page files, so it answers without them.
    if (!key || !(files || isApi)) {
      return isApi ? send(res, 503) : send(res, 503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }, 'The Mera News website could not start. Restart your AI app or your pod.\n');
    }
    if (isApi) return api(req, res, pathname);
    const file = files!.get(pathname);
    if (file) return send(res, 200, file.headers, req.method === 'HEAD' ? undefined : file.body);
    const missing = files!.get('/404.html');
    return missing ? send(res, 404, missing.headers, req.method === 'HEAD' ? undefined : missing.body) : send(res, 404);
  }

  async function listen(at: number): Promise<http.Server> {
    const s = http.createServer((req, res) =>
      onRequest(req, res).catch(() => {
        ctx.log.error('A website request failed.');
        if (!res.headersSent) send(res, 500);
      }),
    );
    await new Promise<void>((resolve, reject) => {
      s.once('error', reject);
      s.listen(at, '127.0.0.1', resolve);
    });
    return s;
  }

  return {
    async start() {
      // Codes die with the old key below; sessions already open carry on.
      loadSessions();
      spent.clear();
      key = '';
      files = undefined;
      quietly(() => rmSync(addressFile, { force: true }));
      try {
        const next = randomBytes(32).toString('base64url');
        writePrivate(keyFile, `${next}\n`);
        key = next;
      } catch {
        ctx.log.error(`The link key could not be written to ${keyFile}, so the website answers that it is unavailable.`);
      }
      const dir = siteDirs().find((d) => existsSync(path.join(d, 'index.html')));
      try {
        if (!dir) throw new Error('missing');
        files = loadSite(dir);
      } catch {
        ctx.log.error('The website files are missing or unreadable, so the website answers that it is unavailable. Reinstall the plugin.');
      }
      // The port, once chosen, is kept. An older version kept it in remote.json: read it once, then drop the phone files so no token hash stays.
      const saved = readKeptPort(portFile);
      const kept = saved ?? readKeptPort(path.join(ctx.dataDir, 'remote.json'));
      for (const f of OLD_REMOTE_FILES) quietly(() => rmSync(path.join(ctx.dataDir, f), { force: true }));
      const first = kept?.configured === configured ? kept.port : configured;
      try {
        server = await listen(first).catch(async (e: NodeJS.ErrnoException) => {
          if (e.code !== 'EADDRINUSE' || first === 0) throw e;
          ctx.log.warn(`Port ${first} is in use, so the website takes another one.`);
          return listen(0);
        });
      } catch {
        ctx.log.error('The website could not start: no port was free.');
        return;
      }
      port = (server.address() as AddressInfo).port;
      if (saved?.port !== port || saved.configured !== configured) quietly(() => writePrivate(portFile, `${JSON.stringify({ configured, port })}\n`));
      try {
        writeFileSync(addressFile, `${JSON.stringify({ port, pid: process.pid })}\n`, { mode: 0o600 });
      } catch {
        ctx.log.error(`The website's address could not be written to ${addressFile}, so no link can open it.`);
      }
    },
    async stop() {
      quietly(() => rmSync(addressFile, { force: true }));
      saveSessions();
      sessions.clear();
      const s = server;
      server = undefined;
      if (!s) return;
      s.closeAllConnections();
      await new Promise<void>((resolve) => s.close(() => resolve()));
    },
    describe() {
      const home = path.resolve(ctx.dataDir, '..', '..', '..');
      return [
        `Website: http://127.0.0.1:${port}/`,
        `A link that opens it, once: mera-news-pod-web link --home ${home}`,
      ];
    },
  };
};

// Where the news comes from: Mera News (a key), the news server on this computer, or another news
// server. The choice is saved in pod.json (the address) and secrets.json (the key) and applies at the
// next start; nothing restarts here. `dataApiKey` is the key in use. Beside it `meraApiKey` and
// `otherServer` keep each key with the one address it belongs to.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createSecureStore } from '../host/secure-file';
import type { PodPaths } from '../config';
import type { PodServices, SourceCheck } from '../plugin-api';
import { PodError } from './ledger';

const MERA_BASE = 'https://api.mera.news';
export const OWN = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;

export interface NewsSourceDeps {
  paths: Pick<PodPaths, 'configFile' | 'secretsFile'>;
  /** The fetch from before the pod's guard, which allows only the origins in the config. */
  fetch: typeof fetch;
  /** Replaces https://api.mera.news; for tests only. */
  base?: string;
  /** MERA_POD_DATA_API_KEY is set. */
  keyFromEnv?: boolean;
}

type Other = { url: string; apiKey: string };

const urlOf = (text: string): URL | null => {
  try {
    return new URL(text);
  } catch {
    return null;
  }
};

const kindOf = (url: string): 'mera' | 'own' | 'other' => (OWN.test(url) ? 'own' : urlOf(url)?.origin === MERA_BASE ? 'mera' : 'other');

const isLoopback = (host: string) => host === 'localhost' || host === '[::1]' || (net.isIPv4(host) && host.startsWith('127.'));

/** Where plain http may carry a key: this computer and this network. */
function thisNetwork(host: string): boolean {
  if (host.startsWith('[')) return host === '[::1]' || /^\[(f[cd]|fe[89ab])/.test(host);
  if (isLoopback(host) || host.endsWith('.local') || !host.includes('.')) return true;
  return net.isIPv4(host) && /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
}

/** The key in use, put where it belongs by the address it is used with. Nothing is written here. */
function placed(url: string, data: string | null, mera: string | null, other: Other | null): { mera: string | null; other: Other | null } {
  if (kindOf(url) === 'mera') return { mera: data ?? mera, other };
  const parsed = urlOf(url);
  if (!parsed) return { mera, other };
  // Only a Mera key is Mera's: a server on this computer may have a key of its own.
  if (isLoopback(parsed.hostname) && (!data || data.startsWith('mera_dk_'))) return { mera: mera ?? (other ? null : data), other };
  // Without a key, what was saved for this address stays.
  return { mera, other: data ? { url, apiKey: data } : other?.url === url ? other : { url, apiKey: '' } };
}

const unreadable = (file: string) => new PodError('config_unreadable', 'Mera News could not save this. Its settings file cannot be read.', `Fix or remove ${file}, then try again.`);
const bad = (message: string, next: string) => new PodError('bad_input', message, next);
const fromApp = (message: string) => new PodError('key_from_app', message, 'Change it in your AI app.');

/** The address of another news server, without its /graphql. */
function otherUrl(text: string): string {
  const url = urlOf(text.trim());
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
    throw bad('This is not a web address. It looks like https://news.example.org.', 'Give the address again.');
  }
  if (url.protocol === 'http:' && !thisNetwork(url.hostname)) {
    throw new PodError('insecure_address', 'This address would send your key unprotected. Use one that starts with https://.', 'Use the https address.');
  }
  return url.origin + url.pathname.replace(/\/+$/, '').replace(/\/graphql$/, '');
}

function readConfig(file: string): Record<string, unknown> {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // reported below
  }
  throw unreadable(file);
}

const STATUS_FIELDS = 'newsServerStatus { lastArticleAt vectorIndexState }';
// The client's topic question with no topics: a server that lacks a field the pod asks for answers 400.
const TOPICS =
  'articleIdsForPersona(query: { topics: [], limitPerTopic: 1 }) { topicResults { topicText articleIds matchMeta { articleId vectorScore textScore stableClusterId } nextCursor hasNextPage } headlineResults { scope countryCode articleIds clusterSizes stableClusterIds } }';
const testQuestion = (search: boolean) =>
  `query NewsServerCheck($since: DateTime) { recentArticleCount(since: $since) ${STATUS_FIELDS} ${TOPICS}${search ? ' searchNewsPage(query: "news", limit: 1) { nextCursor }' : ''} }`;
const BAD_CERTIFICATE = new Set(['DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID']);
const INDEX_NOT_READY = /^(missing|building|failed|outdated|dims_mismatch)$/;

type Answer = {
  data?: { recentArticleCount?: unknown; newsServerStatus?: { lastArticleAt?: string | null; vectorIndexState?: string | null } | null } | null;
  errors?: { extensions?: { code?: unknown } }[];
} | null;

export function createNewsSource(deps: NewsSourceDeps): PodServices['newsSource'] {
  const base = deps.base ?? MERA_BASE;
  const secrets = createSecureStore(deps.paths.secretsFile);
  let chain: Promise<unknown> = Promise.resolve();
  const queued = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };

  const secretsFailed = () => {
    throw unreadable(deps.paths.secretsFile);
  };
  const readKey = (name: string) => secrets.getItemAsync(name).catch(secretsFailed);
  const writeKey = (name: string, value: string | null) => (value ? secrets.setItemAsync(name, value) : secrets.deleteItemAsync(name)).catch(secretsFailed);

  const configUrl = () => String((readConfig(deps.paths.configFile).dataServer as { url?: unknown } | undefined)?.url ?? '');

  /** pod.json read and written whole in one synchronous step, 0600, by temp file and rename, with every other key kept. */
  const saveUrl = (url: string) => {
    const file = deps.paths.configFile;
    const config = readConfig(file);
    const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
    const dataServer = config.dataServer && typeof config.dataServer === 'object' ? (config.dataServer as Record<string, unknown>) : {};
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(tmp, `${JSON.stringify({ ...config, dataServer: { ...dataServer, url } }, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, file);
  };

  async function load() {
    const url = configUrl();
    const [data, mera, text] = [await readKey('dataApiKey'), await readKey('meraApiKey'), await readKey('otherServer')];
    let other: Other | null = null;
    try {
      const o = JSON.parse(text ?? 'null') as Partial<Other> | null;
      if (typeof o?.url === 'string' && urlOf(o.url) && typeof o.apiKey === 'string') other = { url: o.url, apiKey: o.apiKey };
    } catch {
      // A broken entry is no saved server.
    }
    return { url, data, ...placed(url, data, mera, other) };
  }

  /** Every change starts here: the key in use is put in its own place. */
  async function settle() {
    const s = await load();
    if (s.mera) await writeKey('meraApiKey', s.mera);
    if (s.other) await writeKey('otherServer', JSON.stringify(s.other));
    return s;
  }

  /** In this order, so a stop between two writes never leaves a key beside another's address. */
  async function switchTo(url: string, key: string | null) {
    await writeKey('dataApiKey', null);
    saveUrl(url);
    if (key) await writeKey('dataApiKey', key);
  }

  async function post(url: string, key: string | null | undefined, query: string, variables: object) {
    const at = url.replace(/\/+$/, '');
    const res = await deps.fetch(at.endsWith('/graphql') ? at : `${at}/graphql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { 'x-api-key': key } : {}) },
      body: JSON.stringify({ query, variables }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as Answer };
  }

  /** The test question. `answered` is false when nothing at all came back. */
  async function ask(url: string, key: string | null | undefined, search: boolean): Promise<{ check: SourceCheck; answered: boolean }> {
    const at = new Date().toISOString();
    const found = (state: SourceCheck['state'], data?: NonNullable<Answer>['data'], answered = true) => ({
      check: {
        state,
        at,
        lastArticleAt: data?.newsServerStatus?.lastArticleAt ?? null,
        articles24h: typeof data?.recentArticleCount === 'number' ? data.recentArticleCount : null,
      },
      answered,
    });
    let reply: Awaited<ReturnType<typeof post>>;
    try {
      reply = await post(url, key, testQuestion(search), { since: new Date(Date.now() - 86_400_000).toISOString() });
    } catch (e) {
      const code = (e as { cause?: { code?: unknown } }).cause?.code;
      return found(BAD_CERTIFICATE.has(String(code)) ? 'bad_certificate' : 'unreachable', null, false);
    }
    const { status, body } = reply;
    const errors = Array.isArray(body?.errors) ? body.errors : [];
    const has = (code: string) => errors.some((e) => e?.extensions?.code === code);
    if (status === 401 || status === 403 || has('UNAUTHENTICATED')) return found('key_refused');
    if (status === 429 || has('TOO_MANY_REQUESTS')) return found('limit');
    if (has('SEARCH_NOT_OFFERED')) return found('search_off');
    if (has('INDEX_NOT_READY')) {
      // The fields cannot be null, so one error emptied the reply: the times are asked alone.
      const times = await post(url, key, `query NewsServerTimes { ${STATUS_FIELDS} }`, {}).catch(() => null);
      return found('getting_ready', times?.body?.data);
    }
    if (status >= 500) return found('unreachable');
    if (has('GRAPHQL_VALIDATION_FAILED') || (status === 400 && errors.length)) return found('too_old');
    if (errors.length) return found('unreachable');
    if (typeof body?.data?.recentArticleCount !== 'number') return found('not_a_news_server');
    return found(INDEX_NOT_READY.test(body.data.newsServerStatus?.vectorIndexState ?? '') ? 'getting_ready' : 'ok', body.data);
  }

  async function setMera(apiKey: unknown) {
    const given = apiKey === undefined ? null : typeof apiKey === 'string' ? apiKey.trim() : '';
    if (given !== null && deps.keyFromEnv) throw fromApp('Your AI app sets the news key. Change it there.');
    if (given !== null && !/^[\x21-\x7e]{16,200}$/.test(given)) throw bad('This is not a whole key. Copy all of it from the email.', 'Paste the whole key from mera.news/api-key.');
    if (deps.keyFromEnv) {
      // The app's key wins over any saved one, so only the address is written.
      const s = await settle();
      await switchTo(MERA_BASE, s.mera);
      return { set: true as const };
    }
    const key = given ?? (await load()).mera;
    if (!key) throw new PodError('no_saved_key', 'There is no saved key.', 'Paste the key from mera.news/api-key.');
    const { check, answered } = await ask(base, key, false);
    if (check.state === 'key_refused') {
      throw new PodError('data_key_refused', 'The Mera News server did not accept this key. Check it, or ask for a new one.', 'Check the key, or make a new one at mera.news/api-key.');
    }
    if (!answered) throw new PodError('data_server_unreachable', 'The Mera News server could not be reached, so the key was not checked.', 'Check the internet connection, then try again.');
    if (check.state !== 'ok' && check.state !== 'limit' && check.state !== 'getting_ready') {
      throw new PodError('data_server_unreachable', 'The Mera News server did not answer properly. Try again in a few minutes.', 'Try again in a few minutes.');
    }
    await settle();
    await writeKey('meraApiKey', key);
    await switchTo(MERA_BASE, key);
    return { set: true as const, check };
  }

  async function setOther(change: { url?: unknown; apiKey?: unknown }) {
    if (deps.keyFromEnv) throw fromApp('Your AI app sets the news key. Change the address and key there.');
    const saved = (await load()).other;
    const text = change.url === undefined ? saved?.url : change.url;
    if (text === undefined) throw new PodError('no_saved_server', 'No news server was connected before.', 'Give its address and key.');
    const url = otherUrl(String(text));
    if (kindOf(url) === 'mera') throw bad('That is the Mera News server.', 'Choose the Mera News server instead.');
    // A saved key goes only to the address it was saved with.
    const fallback = change.url === undefined || saved?.url === url ? (saved?.apiKey ?? '') : '';
    const key = change.apiKey === undefined ? fallback : typeof change.apiKey === 'string' ? change.apiKey.trim() : ' ';
    if (!/^[\x21-\x7e]{0,500}$/.test(key)) throw bad('This is not a whole key.', 'Copy all of it and paste it again.');

    const { check } = await ask(url, key, true);
    const host = new URL(url).host;
    const fail = (code: string, message: string, next = 'Try again.') => new PodError(code, message, next);
    switch (check.state) {
      case 'key_refused':
        throw fail('data_key_refused', `${host} did not accept this key.`, 'Check the key.');
      case 'unreachable':
        throw fail('data_server_unreachable', `Nothing answered at ${host}. Check the address and that the server is running.`);
      case 'bad_certificate':
        throw fail('bad_certificate', `${host} answered, but its security certificate is not trusted.`);
      case 'not_a_news_server':
        throw fail('not_a_news_server', `${host} answered, but it is not a news server.`, 'Check the address.');
      case 'too_old':
        throw fail('too_old', `${host} is too old for this Mera News. Update it, then try again.`);
      case 'search_off':
        throw fail('search_off', 'This server runs without a key, so it refuses searches. Set MERA_NEWS_API_KEY on it, then try again.');
      case 'limit':
        throw fail('limit', `${host} takes no more requests for now.`, 'Try again in a minute.');
    }
    await settle();
    await writeKey('otherServer', JSON.stringify({ url, apiKey: key }));
    await switchTo(url, key);
    return { set: true as const, check };
  }

  return {
    async get() {
      const s = await load();
      return {
        kind: kindOf(s.url),
        url: s.url,
        keySaved: !!s.mera,
        keyFromApp: !!deps.keyFromEnv,
        other: s.other ? { host: new URL(s.other.url).host, url: s.other.url } : null,
      };
    },

    async check() {
      const url = configUrl();
      const key = deps.keyFromEnv ? process.env.MERA_POD_DATA_API_KEY : await readKey('dataApiKey');
      return (await ask(kindOf(url) === 'mera' ? base : url, key, false)).check;
    },

    forget: (which) =>
      queued(async () => {
        if (which !== 'mera' && which !== 'other') throw bad('Say which saved key to forget.', 'Pass "mera" or "other".');
        const s = await load();
        const otherInUse = kindOf(s.url) === 'other' || s.url === s.other?.url;
        if (which === 'mera' ? kindOf(s.url) === 'mera' : otherInUse) {
          throw new PodError('in_use', 'The news comes from this server, so it cannot be forgotten.', 'Choose another news server first.');
        }
        await settle();
        const gone = which === 'mera' ? s.mera : s.other?.apiKey;
        await writeKey(which === 'mera' ? 'meraApiKey' : 'otherServer', null);
        // Left beside this computer's address, the next change would save it again.
        if (s.data && s.data === gone && !otherInUse && kindOf(s.url) !== 'mera') await writeKey('dataApiKey', null);
        return { ok: true as const };
      }),

    set: (change) =>
      queued(async () => {
        readConfig(deps.paths.configFile);
        if (change?.kind === 'mera') return setMera(change.apiKey);
        if (change?.kind === 'other') return setOther(change);
        if (change?.kind !== 'own') throw bad('Choose a news server.', 'Pass kind "mera", "own" or "other".');
        if (typeof change.url !== 'string' || !OWN.test(change.url)) {
          throw bad('Your own news server runs on this computer, at an address like http://127.0.0.1:8787.', 'Use the address Mera News gives for the news server on this computer.');
        }
        await settle();
        await switchTo(change.url, null);
        return { set: true as const };
      }),
  };
}

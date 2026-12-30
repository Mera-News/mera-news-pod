// Where the news comes from: Mera News (a key) or the store on this computer. The choice is saved in
// pod.json (the address) and secrets.json (the key) and applies at the next start; nothing restarts here.
import fs from 'node:fs';
import path from 'node:path';
import { createSecureStore } from '../host/secure-file';
import type { PodPaths } from '../config';
import type { PodServices } from '../plugin-api';
import { notReady } from './area';
import { PodError } from './ledger';

const MERA_BASE = 'https://api.mera.news';
const OWN = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;
// A field behind the key guard: introspection answers any key, and a refusal comes back as HTTP 200
// with UNAUTHENTICATED (a fake or proxy may answer 401 or 403 instead).
const CHECK = '{ recentArticleCount }';

export interface NewsSourceDeps {
  paths: Pick<PodPaths, 'configFile' | 'secretsFile'>;
  /** The fetch from before the pod's guard, which allows only the origins in the config. */
  fetch: typeof fetch;
  /** Replaces https://api.mera.news; for tests only. */
  base?: string;
  /** MERA_POD_DATA_API_KEY is set. */
  keyFromEnv?: boolean;
}

const kindOf = (url: string): 'mera' | 'own' | 'other' => {
  if (OWN.test(url)) return 'own';
  try {
    return new URL(url).origin === MERA_BASE ? 'mera' : 'other';
  } catch {
    return 'other';
  }
};

const unreadable = () => new PodError('config_unreadable', 'pod.json or secrets.json could not be read, so nothing was saved.', 'Fix or remove the file, then try again.');
const bad = (message: string, next: string) => new PodError('bad_input', `${message} Nothing was saved.`, next);

function readConfig(file: string): Record<string, unknown> {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // reported below
  }
  throw unreadable();
}

export function createNewsSource(deps: NewsSourceDeps): PodServices['newsSource'] {
  const base = deps.base ?? MERA_BASE;
  const secrets = createSecureStore(deps.paths.secretsFile);
  let chain: Promise<unknown> = Promise.resolve();
  const queued = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };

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

  return {
    async get() {
      const config = readConfig(deps.paths.configFile);
      const url = String((config.dataServer as { url?: unknown } | undefined)?.url ?? '');
      const key = await secrets.getItemAsync('dataApiKey').catch(() => {
        throw unreadable();
      });
      return { kind: kindOf(url), url, keySaved: !!key, keyFromApp: !!deps.keyFromEnv, other: null };
    },

    check: notReady,
    forget: notReady,

    set(change) {
      if (change?.kind === 'other') return notReady();
      return queued(async () => {
        readConfig(deps.paths.configFile);
        if (change?.kind === 'own') {
          if (typeof change.url !== 'string' || !OWN.test(change.url)) {
            throw bad('Your own sources run on this computer, at an address like http://127.0.0.1:8787.', 'Use the address Mera News gives for the store on this computer.');
          }
          saveUrl(change.url);
          return { set: true as const };
        }
        if (change?.kind !== 'mera') throw bad('Choose Mera News or your own sources.', 'Pass kind "mera" with a key, or kind "own" with an address.');
        const key = typeof change.apiKey === 'string' ? change.apiKey.trim() : '';
        if (key.length < 16 || key.length > 200) throw bad('The key must be 16 to 200 characters.', 'Paste the whole key from mera.news/api-key.');

        let status: number;
        let refused = false;
        try {
          const res = await deps.fetch(`${base}/graphql`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-api-key': key },
            body: JSON.stringify({ query: CHECK }),
            redirect: 'error',
            signal: AbortSignal.timeout(10_000),
          });
          status = res.status;
          const body = (await res.json().catch(() => null)) as { errors?: { extensions?: { code?: unknown } }[] } | null;
          refused = !!body?.errors?.some((e) => e?.extensions?.code === 'UNAUTHENTICATED');
        } catch {
          throw new PodError('data_server_unreachable', 'Mera News could not be reached, so the key was not checked and nothing was saved.', 'Check the internet connection, then try again.');
        }
        if (status === 401 || status === 403 || refused) throw new PodError('data_key_refused', 'Mera News did not accept that key. Nothing was saved.', 'Check the key, or make a new one at mera.news/api-key.');
        if (status < 200 || status > 299) throw new PodError('data_server_unreachable', 'Mera News did not answer properly, so the key was not checked and nothing was saved.', 'Try again in a few minutes.');

        await secrets.setItemAsync('dataApiKey', key).catch(() => {
          throw unreadable();
        });
        saveUrl(MERA_BASE);
        return { set: true as const };
      });
    },
  };
}

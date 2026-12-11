// Everything the client takes from its host, on Node: files in the pod's home, the log, and a
// fetch that reaches only the addresses the config names.
import { pathToFileURL } from 'node:url';
import i18next from 'i18next';
import type { LoadedConfig } from '../config';
import { createApolloClient } from './apollo';
import { guardDatabaseVersion } from './db-version';
import { guardedFetch, installGlobalFetch } from './fetch-guard';
import { createAsyncStorage } from './kv-file';
import { createLifecycle } from './lifecycle';
import { acquireLock } from './lock';
import { createSecureStore } from './secure-file';
import { consoleSink, createRedactor, createTelemetry, type Level, type Sink } from './telemetry';

export interface HostDeps {
  /** The client's OpenAI-compatible transport, built by the caller from `cfg.ai`; none when the pod has no AI service. */
  llmTransport: unknown;
  /** Where log lines go. Default: the console. */
  sink?: Sink;
  minLevel?: Level;
}

function locales(cfg: LoadedConfig) {
  if (cfg.language) {
    return [{ languageTag: cfg.region ? `${cfg.language}-${cfg.region}` : cfg.language, languageCode: cfg.language, regionCode: cfg.region ?? null }];
  }
  const tag = Intl.DateTimeFormat().resolvedOptions().locale;
  const parsed = new Intl.Locale(tag);
  return [{ languageTag: tag, languageCode: parsed.language, regionCode: parsed.region ?? null }];
}

// Every member the client's PlatformHost has at the pinned client version. The client ships no type
// declarations, so a misspelt member would compile; this catches it when the host is built.
const REQUIRED_MEMBERS = ['env', 'appState', 'sentry', 'fetch', 'asyncStorage', 'secureStore', 'getLocales', 'auth', 'apolloClient', 'createDatabaseAdapter', 'i18n'];
const OPTIONAL_MEMBERS = [
  'isDev', 'devReload', 'keepAwake', 'updates', 'getCurrentPathname', 'captureSpot', 'submitFeatureRequest', 'devDump',
  'isRequestTimeoutError', 'netInfo', 'applyLanguage', 'canTranslateIntoLanguage', 'clearTranslationFailuresFor',
  'setLateTranslationSink', 'bumpTranslationEpoch', 'showNotifiedToast', 'showDialog', 'hapticLight', 'onDeviceModel',
  'llmTransport', 'harness', 'recordForeground', 'runKeychainAccessibilityMigration', 'hydrateHostState', 'resetHostState',
  'chatGoesToOwnAiService',
];

const CHAT_LINES = {
  chat: {
    replyLeakFallback: 'Got it. Anything else you would like to add?',
    replyProcessFallback: "Sorry, I didn't get to that. Could you say it again?",
    turnNoAnswer: "I couldn't do that. Try asking another way.",
    factRemovedLine: "I removed {{facts}} because I couldn't find news topics. What would you like me to save instead?",
  },
  trackedStories: {
    followCardLine: 'This one is good to follow. Tick what you want and new articles land in Followed stories.',
  },
};

export function assertHostShape(host: object): void {
  const keys = Object.keys(host);
  const missing = REQUIRED_MEMBERS.filter((k) => !keys.includes(k));
  const unknown = keys.filter((k) => !REQUIRED_MEMBERS.includes(k) && !OPTIONAL_MEMBERS.includes(k));
  if (missing.length || unknown.length) {
    throw new Error(`the pod's platform host does not match the client: missing ${missing.join(', ') || 'none'}, unknown ${unknown.join(', ') || 'none'}`);
  }
}

export function createNodeHost(cfg: LoadedConfig, deps: HostDeps) {
  const redact = createRedactor(cfg.secrets);
  const sink = deps.sink ?? consoleSink;
  const sentry = createTelemetry(redact, sink, deps.minLevel);
  const appState = createLifecycle();

  const origins = new Set(allowedOrigins(cfg));
  // The last answer from each server: 401 or 403 from the AI service or the data server means the
  // key is wrong, which only the person can fix.
  const lastStatus = new Map<string, number>();
  const fetch = guardedFetch(origins, (line) => sink('warning', redact(line)), (origin, status) => lastStatus.set(origin, status));

  const auth = {
    getJwtToken: async () => 'local',
    getCookie: () => 'local',
    invalidateJwtCache() {},
    // shortcut: the pod has one reader and no sign-in, so the data server is trusted with a fixed token, upgrade when it needs per-user sessions.
    recordAuthFailure() {
      sentry.captureMessage('the data server refused the key', { level: 'warning' });
    },
  };

  const i18n = i18next.createInstance();
  // The app's English for the few lines the chat engine writes itself, not HTML-escaped (as the app sets it): the text is shown as plain text.
  void i18n.init({ lng: 'en', fallbackLng: 'en', resources: { en: { translation: CHAT_LINES } }, interpolation: { escapeValue: false }, initAsync: false });

  const host = {
    env: {
      EXPO_PUBLIC_GRAPHQL_SERVER_ENDPOINT: cfg.dataServer.graphqlUrl,
      EXPO_PUBLIC_INFERENCE_ENDPOINT: 'http://127.0.0.1:9',
      EXPO_PUBLIC_AUTH_ENDPOINT: 'http://127.0.0.1:9',
    },
    appState,
    sentry,
    fetch,
    netInfo: {
      fetch: async () => ({ isConnected: true, isInternetReachable: true, type: 'other' }),
      addEventListener: () => () => {},
    },
    asyncStorage: createAsyncStorage(cfg.paths.kvFile),
    secureStore: createSecureStore(cfg.paths.secureFile),
    getLocales: () => locales(cfg),
    auth,
    apolloClient: createApolloClient({ uri: cfg.dataServer.graphqlUrl, fetch, apiKey: cfg.dataServer.apiKey, telemetry: sentry, onUnauthorized: auth.recordAuthFailure }),
    createDatabaseAdapter(options: Record<string, unknown>) {
      // WatermelonDB writes migration progress to stdout, which belongs to the pod's log alone.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@nozbe/watermelondb/utils/common/logger').default.silence();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const SQLiteAdapter = require('@nozbe/watermelondb/adapters/sqlite').default;
      // WatermelonDB's Node driver (DatabaseDriver.js getPath) prefixes cwd + '/' to any dbName that does not
      // start with '/' or 'file:', which breaks C:\ paths; the file: URL is turned back into a path by sqlite-driver.
      return new SQLiteAdapter({ ...options, dbName: pathToFileURL(cfg.paths.dbFile).href });
    },
    i18n,
    llmTransport: deps.llmTransport,
    // Chat goes to the AI service the person set, so the explainer says so instead of naming Mera's confidential models.
    chatGoesToOwnAiService: true,
    // The row is already in the inbox. Its text can name a fact, so the log gets its type only.
    showNotifiedToast: (_row: unknown, opts: { type: string }) => sentry.captureMessage(`inbox row: ${opts.type}`, { level: 'info' }),
  };
  assertHostShape(host);

  const guards = {
    /** True while the latest answer from `origin` refused the request's credentials. */
    refusedBy: (origin: string) => [401, 403].includes(lastStatus.get(origin) ?? 0),
    /**
     * Lets the client reach `ai` in place of the AI service it had, every other origin kept, and
     * blanks its key out of the log first. Its last refusal is forgotten: the key may be new.
     */
    allowAi(ai: LoadedConfig['ai']) {
      if (ai?.apiKey && !cfg.secrets.includes(ai.apiKey)) cfg.secrets.push(ai.apiKey);
      const next = allowedOrigins({ ...cfg, ai });
      origins.clear();
      for (const origin of next) origins.add(origin);
      if (ai) lastStatus.delete(ai.origin);
    },
    appState,
    redact,
    installGlobalFetch: () => installGlobalFetch(fetch),
    acquireLock: () => acquireLock(cfg.paths.lockFile),
    guardDatabaseVersion: (codeVersion: number) => guardDatabaseVersion(cfg.paths.dbFile, codeVersion),
  };

  return { host, guards };
}

/** The origins the client's fetch may reach: what the config names, the Mera News app notifier included when on. */
export function allowedOrigins(cfg: Pick<LoadedConfig, 'dataServer' | 'ai' | 'notify'>): string[] {
  return [cfg.dataServer.origin, cfg.ai?.origin, cfg.notify.ntfy?.origin, cfg.notify.webhook?.origin].filter((o): o is string => !!o);
}

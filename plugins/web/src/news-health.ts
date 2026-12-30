// How the news server is doing: its problems, its fetches and its size, the same for the News server
// screen, the Feed's line and the sign on Settings.
import { statSync, statfsSync } from 'node:fs';
import path from 'node:path';
import type { PodServices, PodStatus, SourceCheck } from 'mera-news-pod/plugin-api';
import { appHome, appPaths, type NewsServerView } from './app-home';
import { isOwn } from './news-source';
import type { NewsHealth, ProblemCode, SourcesReply } from './reply-types';
import { ADDED_FILE, askStore, newsServerView, readSources } from './sources';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** About what one article takes on disk. */
const ARTICLE_BYTES = 8_000;
const INTERVALS = [30, 60, 180, 360, 720, 1440];
const CONNECTION = /did not answer within|ENOTFOUND|ECONN|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT/;

export interface HealthInput {
  now: number;
  kind: NewsHealth['kind'];
  host: string;
  status: Pick<PodStatus, 'ai' | 'reading' | 'everyMinutes' | 'lastRunAt' | 'nextReadAt' | 'readingNow' | 'problems'>;
  /** The launcher's view; null without a launcher, and for a server elsewhere. */
  server: NewsServerView | null;
  /** null when the server on this computer does not answer, and for a server elsewhere. */
  sources: SourcesReply | null;
  /** The last check of a server elsewhere. */
  check: SourceCheck | null;
  newsBytes: number;
  freeBytes: number | null;
  /** How many articles are newer than the start of each of the last 24 hours, oldest first, and than 24 hours ago. */
  counts: { hours: { from: string; count: number }[]; last24: number } | null;
  /** When publications were last added. */
  addedAt: number | null;
}

type Problem = NewsHealth['problems'][number];

export function healthOf(i: HealthInput): NewsHealth {
  const { now, kind, status, server, sources, check, counts } = i;
  const problems: Problem[] = [];
  const stops = (code: ProblemCode, vars: Problem['vars'] = {}) => problems.push({ code, stops: true, vars });
  const warn = (code: ProblemCode, vars: Problem['vars'] = {}) => problems.push({ code, stops: false, vars });

  const own = kind === 'own';
  const every = own ? (server?.everyMinutes ?? null) : null;
  const local = sources?.status;
  const fetching = !!local && (local.fetching || !!local.ingest);
  const endedAt = local?.lastIngestAt ?? null;

  let lastFetch: { endedAt: string; seconds: number | null } | null = null;
  if (endedAt) {
    const end = Date.parse(endedAt);
    const started = sources!.feeds.flatMap((f) => (f.lastFetchAt ? [Date.parse(f.lastFetchAt)] : []));
    // A publication asked after the last full fetch ended means a fetch was cut short, so no time is known.
    const whole = started.length > 0 && started.every((t) => t <= end);
    lastFetch = { endedAt, seconds: whole ? Math.round((end - Math.min(...started)) / 1000) : null };
  }

  const newest = counts?.last24 ?? null;
  const day = counts ? counts.hours.map((h, n) => ({ from: h.from, articles: h.count - (counts.hours[n + 1]?.count ?? 0) })) : null;
  // One day of news needs older news beside it, and a publication's first fetch is not a day's news.
  const settled = !!local && newest !== null && local.articles > newest && !(i.addedAt !== null && now - i.addedAt < DAY);
  const growsPerDay = settled ? newest * ARTICLE_BYTES : null;

  if (own) {
    // An older version's copy can run while the program is not here.
    const gone = !!server && !['ready', 'starting'].includes(server.running) && (server.state === 'not_downloaded' || server.state === 'unsupported');
    if (server?.running === 'failed') stops('stopped');
    else if (gone) stops('missing');
    if (local?.model.state === 'failed') stops('model');
  }

  const feeds = sources?.feeds ?? [];
  const failed = feeds.filter((f) => f.status === 'failed' || f.status === 'refused');
  const allFailed = feeds.length > 0 && failed.length === feeds.length;
  if (allFailed) {
    if (failed.every((f) => CONNECTION.test(f.reason ?? ''))) stops('offline', { total: feeds.length });
    else stops('all_failed', { total: feeds.length });
  }

  if (!own) {
    const readWorked = !!check && !!status.lastRunAt && status.lastRunAt > check.at && !status.problems.some((p) => p.code === 'read_failing');
    const state = readWorked ? null : check?.state;
    if (state === 'key_refused' || status.problems.some((p) => p.code === 'data_key_refused')) stops('key');
    // The count starts again at midnight UTC.
    const midnight = check ? new Date(check.at).setUTCHours(24, 0, 0, 0) : 0;
    if (kind === 'mera' && state === 'limit' && now < midnight) stops('limit', { at: new Date(midnight).toISOString() });
    if (state === 'unreachable' || state === 'bad_certificate' || state === 'not_a_news_server') stops('unreachable');
    if (kind === 'other' && state === 'getting_ready') stops('getting_ready');
    if (kind === 'other' && state === 'too_old') stops('too_old');
  }

  if (every !== null && server?.running === 'ready' && !fetching && local?.model.state === 'ready' && endedAt && now - Date.parse(endedAt) > 2 * every * MIN) {
    warn('late', { at: endedAt });
  }
  // Measured against the time of the check, so an old check never makes fresh news look old.
  if (!own && check?.lastArticleAt && Date.parse(check.at) - Date.parse(check.lastArticleAt) > (kind === 'mera' ? 6 : 24) * HOUR) {
    warn('stale', { at: check.lastArticleAt });
  }
  const paused = status.reading !== 'on';
  if (status.ai && (paused || (status.lastRunAt && now - Date.parse(status.lastRunAt) > 2 * status.everyMinutes * MIN))) {
    warn('not_read', { at: status.lastRunAt ?? '' });
  }

  if (own) {
    const free = i.freeBytes;
    if (free !== null && free < 2e9) warn('disk_low', { free });
    else if (free !== null && growsPerDay && free < 30 * growsPerDay) warn('disk_grows', { free, perDay: growsPerDay });
    const seconds = lastFetch?.seconds;
    if (every !== null && seconds && seconds > every * 60) {
      warn('too_long', { seconds, minutes: every, better: INTERVALS.find((m) => m * 60 >= 2 * seconds) ?? 1440 });
    }
    if (!allFailed) {
      // One that never worked has not failed for 3 days when it was only just added.
      const fresh = i.addedAt !== null && now - i.addedAt < 3 * DAY;
      const long = failed.filter((f) => (f.lastSuccessAt ? now - Date.parse(f.lastSuccessAt) >= 3 * DAY : !fresh));
      if (failed.length >= 3 && failed.length * 5 >= feeds.length) warn('many_failed', { failed: failed.length, total: feeds.length });
      else if (long.length) warn('some_failed', { failed: long.length, days: 3 });
    }
    if (server?.update) warn('update', { version: server.update.version, bytes: server.update.bytes });
  }

  // The server's clock counts from its own start. When the fetch before the next one did not come, only "within" can be said.
  let nextFetchAt: string | null = null;
  if (every !== null && server?.startedAt && server.running === 'ready' && !fetching && endedAt) {
    const start = Date.parse(server.startedAt);
    const next = start + (Math.floor((now - start) / (every * MIN)) + 1) * every * MIN;
    if (Date.parse(endedAt) >= next - every * MIN - MIN) nextFetchAt = new Date(next).toISOString();
  }

  return {
    kind,
    host: i.host,
    everyMinutes: every,
    problems,
    read: status.ai ? { lastAt: status.lastRunAt, nextAt: status.nextReadAt, now: status.readingNow, paused } : null,
    own: own
      ? {
          lastFetch,
          nextFetchAt,
          newsBytes: i.newsBytes,
          growsPerDay,
          freeBytes: i.freeBytes,
          // shortcut: the server keeps no count of its fetches, so "fewer than 2" is read as news in under 2 hours of the day.
          day: day && day.filter((h) => h.articles > 0).length > 1 ? day : null,
          new24h: newest,
        }
      : null,
    check: own ? null : check,
  };
}

/** 24 hour starts and 24 hours ago, in one request. */
async function counts(host: string, now: number): Promise<NonNullable<HealthInput['counts']>> {
  const hour = Math.floor(now / HOUR) * HOUR;
  const froms = Array.from({ length: 24 }, (_, n) => new Date(hour - (23 - n) * HOUR).toISOString());
  const fields = [...froms, new Date(now - DAY).toISOString()].map((since, n) => `h${n}: recentArticleCount(since: "${since}")`).join(' ');
  const r = await askStore<Record<string, number>>(host, 'LocalDay', `query LocalDay { ${fields} }`);
  return { hours: froms.map((from, n) => ({ from, count: r[`h${n}`] })), last24: r.h24 };
}

const orNull = <T>(fn: () => T): T | null => {
  try {
    return fn();
  } catch {
    return null;
  }
};

/** The last check lives here, so the route that makes one is here too. */
export function createNewsHealth(services: Pick<PodServices, 'newsSource' | 'reading'>, dataDir: string) {
  let last: { url: string; check: SourceCheck } | null = null;
  let asking: Promise<SourceCheck> | null = null;
  const check = (url: string) =>
    (asking ??= services.newsSource
      .check()
      .then((found) => {
        last = { url, check: found };
        return found;
      })
      .finally(() => (asking = null)));

  async function health(): Promise<NewsHealth> {
    const [source, status] = await Promise.all([services.newsSource.get(), services.reading.status()]);
    const now = Date.now();
    const kind = isOwn(source.url) ? 'own' : source.kind === 'mera' ? 'mera' : 'other';
    const host = orNull(() => new URL(source.url).host) ?? '';
    const input: HealthInput = { now, kind, host, status, server: null, sources: null, check: null, newsBytes: 0, freeBytes: null, counts: null, addedAt: null };

    if (kind !== 'own') {
      const known = () => (last?.url === source.url ? last.check : null);
      // The one time this asks a server elsewhere by itself: a read failed, and the reason is not fresh.
      const failing = status.problems.some((p) => p.code === 'read_failing' || p.code === 'data_key_refused');
      const old = known();
      if (failing && (!old || now - Date.parse(old.at) > 5 * MIN)) await check(source.url).catch(() => {});
      return healthOf({ ...input, check: known() });
    }

    const running = status.dataServer.host;
    const [server, sources] = await Promise.all([
      newsServerView(),
      // The pod still runs on the old address until it restarts.
      isOwn(`http://${running}`) ? readSources(running).catch(() => null) : null,
    ]);
    const data = server?.data ?? appPaths(appHome()).storeHome;
    const size = (file: string) => orNull(() => statSync(path.join(data, file)).size) ?? 0;
    return healthOf({
      ...input,
      server,
      sources,
      counts: sources ? await counts(running, now).catch(() => null) : null,
      newsBytes: size('news.db') + size('news.db-wal'),
      freeBytes: orNull(() => {
        const disk = statfsSync(data);
        return disk.bavail * disk.bsize;
      }),
      addedAt: orNull(() => statSync(path.join(dataDir, ADDED_FILE)).mtimeMs),
    });
  }

  const reads: Record<string, () => Promise<unknown>> = { '/api/news-health/': health };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    '/api/news-source/check/': async () => check((await services.newsSource.get()).url),
  };
  return { reads, writes };
}

// The news server: a download of its own, fetched when the reader asks, or for an install whose news
// already comes from it. This module only touches files under the app home, like update.ts; the
// supervisor owns the timing.
import fs from 'node:fs';
import path from 'node:path';
import { NEWS_SERVER_UNSUPPORTED, appPaths, cliIn, newsServerCli, newsServerNeed, readLauncherState, type NewsServerNeed, type NewsServerView } from '../../../web/src/app-home';
import { NewsError } from '../../../web/src/news';
import { currentVersion, drop, fetchAsset, FetchError, newer, newsServerAsset, parse, readText, renameWhenFree, RM } from './update';

/** The news server that every Mera News from 0.4.23 to 0.4.25 carried inside its version, as store/. */
const CARRIED_ID = '2cfd05eb763c';
const CARRIED_FROM = [0, 4, 23];

export const programDir = (app: string, id: string) => path.join(appPaths(app).newsServer, id);

const ISSUES = 'https://github.com/Mera-News/mera-news-pod/issues';
const ERRORS = {
  news_server_unsupported: NEWS_SERVER_UNSUPPORTED,
  news_server_offline: ['GitHub could not be reached, so the news server was not downloaded.', 'Check the internet connection, then try again.'],
  news_server_cut: ['The connection was lost during the download.', 'Try again. The download starts from the beginning.'],
  news_server_release: ['The news server could not be downloaded from GitHub.', `Try again in an hour. If it fails again, tell Mera News at ${ISSUES}.`],
  news_server_checksum: ['The download does not match its checksum, so it was not installed.', `Try again. If it fails again, tell Mera News at ${ISSUES}.`],
  news_server_no_space: ['There is not enough free space. The news server needs about {} MB while it is installed.', 'Free some space, then try again.'],
  news_server_failed: ["The news server's folder could not be changed.", 'Check that {} can be written and that no other program uses it, then try again.'],
  news_server_updating: ['Mera News is updating.', 'Try again when the update is finished.'],
  news_server_downloading: ['The news server is still downloading.', 'Cancel the download first.'],
  news_server_in_use: ['Your news comes from this news server.', 'Choose another news server first.'],
  news_server_not_in_use: ['Your news does not come from this news server.', 'Choose it first, then try again.'],
} as const;

export function newsError(code: keyof typeof ERRORS, fill = ''): NewsError {
  const [message, next] = ERRORS[code];
  return new NewsError(code, message.replace('{}', fill), next.replace('{}', fill));
}

function freeBytes(app: string): number {
  const s = fs.statfsSync(app);
  return s.bavail * s.bsize;
}

/** What `need` takes while it is installed; the 5% is what its thousands of files take beyond their size. */
const room = (need: NewsServerNeed) => Math.ceil((need.bytes + need.unpackedBytes) * 1.05);
const noSpace = (need: NewsServerNeed) => newsError('news_server_no_space', String(Math.ceil(room(need) / 1e6)));

/** The sentence for whatever ended a try to get `need`. */
export function toNewsError(e: unknown, app: string, need: NewsServerNeed): NewsError {
  if (e instanceof NewsError) return e;
  if (e instanceof FetchError && e.kind !== 'unpack') return newsError(`news_server_${e.kind}`);
  // tar gives no error number, so an unpack that leaves too little room is a full disk.
  if ((e as NodeJS.ErrnoException).code === 'ENOSPC' || freeBytes(app) < room(need)) return noSpace(need);
  return newsError('news_server_failed', appPaths(app).newsServer);
}

const list = (dir: string): string[] => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
};

/** versions/<v>/store of an older Mera News. Its program opens the news as later ones leave it, until one changes the news file. */
export function carriedStore(app: string): string | null {
  const { versions } = appPaths(app);
  const carries = list(versions).filter((v) => {
    const at = parse(v);
    return at && !newer(CARRIED_FROM, at) && fs.existsSync(cliIn(path.join(versions, v, 'store')));
  });
  const newest = carries.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).at(-1);
  return newest ? path.join(versions, newest, 'store') : null;
}

/** The same, when it is the program `id` names; else null. */
export const oldStore = (app: string, id: string): string | null => (id === CARRIED_ID ? carriedStore(app) : null);

export interface GetNewsServer {
  appHome: string;
  /** The Mera News version that needs it: its release carries the download. */
  version: string;
  need: NewsServerNeed;
  platform: NodeJS.Platform;
  fetchImpl: typeof fetch;
  base?: string;
  arch?: string;
  signal?: AbortSignal;
  onBytes?: (n: number) => void;
  onUnpack?: () => void;
}

/** Leaves the news server at news-server/<id>: copied from an older version, or downloaded. */
export async function getNewsServer(o: GetNewsServer): Promise<void> {
  const { id } = o.need;
  const dest = programDir(o.appHome, id);
  if (fs.existsSync(cliIn(dest))) return;
  if (freeBytes(o.appHome) < room(o.need)) throw noSpace(o.need);
  const from = oldStore(o.appHome, id);
  if (!from) return fetchAsset({ ...o, tag: `v${o.version}`, name: newsServerAsset(id, o.platform, o.arch), dest, expect: id, what: 'the news server' });
  // Copied, never moved: the version it came from needs its own store if it comes back.
  const partial = `${dest}.partial`;
  o.onUnpack?.();
  fs.rmSync(partial, RM);
  try {
    await fs.promises.cp(from, partial, { recursive: true, verbatimSymlinks: true, mode: fs.constants.COPYFILE_FICLONE, filter: () => !o.signal?.aborted });
    const notices = path.join(path.dirname(from), 'THIRD-PARTY-NOTICES');
    if (fs.existsSync(notices)) fs.copyFileSync(notices, path.join(partial, 'THIRD-PARTY-NOTICES'));
    fs.writeFileSync(path.join(partial, 'VERSION'), `${id}\n`);
    o.signal?.throwIfAborted();
    fs.rmSync(dest, RM);
    await renameWhenFree(partial, dest);
  } finally {
    drop(partial);
  }
}

/** Beside what is being deleted. Not `.old`: that is the name a person gives a copy of their own. */
export const removing = (dir: string) => `${dir}.removing`;

/** Removes what an interrupted try or removal left, and every news server current and previous do not need. */
export function sweepNewsServer(app: string): void {
  const p = appPaths(app);
  for (const d of [p.newsServer, p.storeHome, ...list(p.versions).map((v) => path.join(p.versions, v, 'store'))]) drop(removing(d));
  const current = currentVersion(app);
  if (!current) return;
  const keep = new Set([current, readText(p.previous)].map((v) => v && newsServerNeed(path.join(p.versions, v))?.id));
  // Only what is surely ours: a person may have linked the folder to one with files of their own.
  for (const e of list(p.newsServer)) {
    const dir = path.join(p.newsServer, e);
    if (/^[0-9a-z-]{1,40}\.(download|partial)$/.test(e) || (!keep.has(e) && readText(path.join(dir, 'VERSION')) === e)) drop(dir);
  }
}

/**
 * Moves the program (with deleteData the news and sources too) out of the way at once, the copies
 * older versions carry included; the promise settles when the disk space is back.
 */
export function removeNewsServer(app: string, deleteData: boolean): Promise<void> {
  const p = appPaths(app);
  const gone: string[] = [];
  for (const from of [p.newsServer, ...(deleteData ? [p.storeHome] : []), ...list(p.versions).map((v) => path.join(p.versions, v, 'store'))]) {
    if (!fs.lstatSync(from, { throwIfNoEntry: false })) continue;
    const to = removing(from);
    try {
      // A link the person made is moved and removed as a link.
      fs.rmSync(to, { recursive: true, force: true });
      fs.renameSync(from, to);
    } catch {
      throw newsError('news_server_failed', from);
    }
    gone.push(to);
  }
  return Promise.all(gone.map((d) => fs.promises.rm(d, { recursive: true, force: true }))).then(
    () => {},
    () => {},
  );
}

function sizeOf(dir: string): number {
  let total = 0;
  try {
    for (const name of fs.readdirSync(dir, { recursive: true }) as string[]) {
      const s = fs.lstatSync(path.join(dir, name), { throwIfNoEntry: false });
      if (s?.isFile()) total += s.size;
    }
  } catch {
    // No folder yet.
  }
  return total;
}

/** Minutes between the news server's fetches, from launcher.json; null: only when asked. */
export function readEvery(app: string): number | null {
  try {
    const every = (JSON.parse(fs.readFileSync(appPaths(app).launcherFile, 'utf8')) as { everyMinutes?: unknown }).everyMinutes;
    if (every === null || (Number.isInteger(every) && (every as number) >= 30 && (every as number) <= 1440)) return every as number | null;
  } catch {
    // No setting yet.
  }
  return 30;
}

export function saveEvery(app: string, everyMinutes: number | null): void {
  const file = appPaths(app).launcherFile;
  let kept = {};
  try {
    kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // Nothing to keep.
  }
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify({ ...kept, everyMinutes }, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

/**
 * Why the news server ended, from what it wrote: its last refusal line. The message of code `error`
 * is dropped, because it can be raw text such as EADDRINUSE.
 */
export function faultOf(text: string): NewsServerView['fault'] {
  for (const line of text.split('\n').reverse()) {
    try {
      const r = JSON.parse(line) as { ok?: unknown; code?: unknown; message?: unknown };
      if (r.ok !== false || typeof r.code !== 'string') continue;
      return { code: r.code, message: r.code !== 'error' && typeof r.message === 'string' ? r.message.slice(0, 300) : null };
    } catch {
      // Not one of its JSON lines.
    }
  }
  return null;
}

/** What the supervisor knows beyond the disk. */
export interface Live {
  job: { phase: 'downloading' | 'unpacking'; doneBytes: number; update: boolean; version: string; need: NewsServerNeed } | null;
  error: NewsServerView['error'];
  running: NewsServerView['running'];
  startedAt?: string | null;
  doing?: NewsServerView['doing'];
  deleted?: number | null;
  fault?: NewsServerView['fault'];
}

export function newsServerView(app: string, inUse: boolean, live: Live = { job: null, error: null, running: 'off' }): NewsServerView {
  const p = appPaths(app);
  const need = newsServerNeed(p.current);
  // Until it is copied, an older version's own store runs where it is for news that comes from it.
  const here = !!need && (newsServerCli(app) !== null || (inUse && oldStore(app, need.id) !== null));
  const job = live.job && !live.job.update ? live.job : null;
  const state = !need ? 'unsupported' : here ? 'downloaded' : (job?.phase ?? 'not_downloaded');
  const offered = readLauncherState(app).update;
  let update: NewsServerView['update'] = null;
  if (need && live.job?.update && live.job.need.id !== need.id) update = { version: live.job.version, bytes: live.job.need.bytes, doneBytes: live.job.doneBytes };
  else if (need && offered?.latest && offered.newsServer && offered.newsServer.id !== need.id) update = { version: offered.latest, bytes: offered.newsServer.bytes, doneBytes: null };
  return {
    state,
    error: live.error,
    doneBytes: state === 'downloading' ? job!.doneBytes : 0,
    bytes: need?.bytes ?? null,
    diskBytes: need?.unpackedBytes ?? null,
    modelBytes: need?.modelBytes ?? null,
    program: p.newsServer,
    data: p.storeHome,
    dataBytes: sizeOf(p.storeHome),
    inUse,
    running: live.running,
    update,
    everyMinutes: readEvery(app),
    startedAt: live.startedAt ?? null,
    doing: live.doing ?? null,
    deleted: live.deleted ?? null,
    fault: live.fault ?? null,
  };
}

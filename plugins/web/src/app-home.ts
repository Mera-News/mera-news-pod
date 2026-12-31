// The app home of the one-command install: where the launcher keeps its files, and the few calls
// the bundle makes to the launcher (IPC to the supervisor, its control server, the current link).
// Files are read by path only; a read error gives null or a default, never a throw.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export type LauncherMessage = { meraNews: 'restart' } | { meraNews: 'update' } | { meraNews: 'uninstall'; deleteData: boolean };

export interface AppPaths {
  launcher: string;
  /** What a shortcut runs: the .vbs on Windows, the launcher itself elsewhere. */
  hidden: string;
  current: string;
  previous: string;
  pendingUpdate: string;
  versions: string;
  runFile: string;
  updateFile: string;
  launcherFile: string;
  storeHome: string;
  lock: string;
  logs: string;
  /** Holds one folder per news server, named by its id. */
  newsServer: string;
}

/** versions/<v>/news-server.json: the news server this version of Mera News runs. */
export interface NewsServerNeed {
  id: string;
  bytes: number;
  unpackedBytes: number;
  modelBytes: number;
}

export interface NewsServerView {
  state: 'unsupported' | 'not_downloaded' | 'downloading' | 'unpacking' | 'downloaded';
  /** Why the last try ended. Cleared when the next one starts, and by cancel. */
  error: { code: string; message: string; next: string } | null;
  /** Of `bytes`, while downloading; else 0. */
  doneBytes: number;
  /** The download, its size on disk and the search model fetched later. null when unsupported. */
  bytes: number | null;
  diskBytes: number | null;
  modelBytes: number | null;
  /** The folder the program goes in, and the folder of the news, sources and search model. */
  program: string;
  data: string;
  /** What `data` holds now, the search model included; 0 when there is none. */
  dataBytes: number;
  /** News comes from it, so it cannot be removed. */
  inUse: boolean;
  running: 'off' | 'starting' | 'ready' | 'failed' | 'waiting';
  /** The offered Mera News version that brings another news server; doneBytes while it is being fetched. */
  update: { version: string; bytes: number; doneBytes: number | null } | null;
  /** How often it fetches by itself; null: only when asked. 30 when never set. */
  everyMinutes: number | null;
  /** When the running server was started. */
  startedAt: string | null;
  /** Set the moment it is asked for, before the work begins. */
  doing: 'restarting' | 'deleting' | null;
  /** How many articles the last "Delete old news" deleted. */
  deleted: number | null;
  /** Why it stopped. `message` is null for code 'error': the site has a general sentence. */
  fault: { code: string; message: string | null } | null;
}

export interface LauncherState {
  storePort: number | null;
  ownSources: boolean;
  update: { current: string; latest: string | null; failed: string | null; checkedAt: string | number | null; newsServer: { id: string; bytes: number } | null } | null;
}

export interface RunFile {
  pid: number;
  version: string;
  controlPort: number;
  token: string;
  storePid: number | null;
}

export function appHome(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home: string = os.homedir()): string {
  if (env.MERA_NEWS_APP_HOME) return env.MERA_NEWS_APP_HOME;
  if (platform === 'win32') return path.win32.join(env.LOCALAPPDATA || path.win32.join(home, 'AppData', 'Local'), 'Mera News');
  return path.posix.join(home, '.mera-news');
}

export function appPaths(app: string, platform: NodeJS.Platform = process.platform): AppPaths {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const win = platform === 'win32';
  const j = (...s: string[]) => p.join(app, ...s);
  return {
    launcher: j(win ? 'mera-news.cmd' : 'mera-news'),
    hidden: j(win ? 'mera-news.vbs' : 'mera-news'),
    current: j('current'),
    previous: j('previous'),
    pendingUpdate: j('pending-update'),
    versions: j('versions'),
    runFile: j('run.json'),
    updateFile: j('update.json'),
    launcherFile: j('launcher.json'),
    storeHome: j('store'),
    lock: j('launcher.lock.db'),
    logs: j('logs'),
    newsServer: j('news-server'),
  };
}

export function installed(app: string, platform: NodeJS.Platform = process.platform): boolean {
  return fs.existsSync(appPaths(app, platform).launcher);
}

export function supervised(): boolean {
  return process.env.MERA_NEWS_LAUNCHER === '1' && typeof process.send === 'function';
}

export function askLauncher(msg: LauncherMessage): boolean {
  // A send on a closed channel emits an unhandled 'error' on process; the launcher is gone anyway.
  if (!supervised() || !process.connected) return false;
  process.send!(msg);
  return true;
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// An id becomes a folder name, so nothing else passes.
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-z-]{1,40}$/.test(v);
const isSize = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

/** null when the file is missing or broken: this version has no news server for this computer. */
export function newsServerNeed(versionDir: string): NewsServerNeed | null {
  const n = readJson(path.join(versionDir, 'news-server.json'));
  if (!n || !isId(n.id) || !isSize(n.bytes) || !isSize(n.unpackedBytes) || !isSize(n.modelBytes)) return null;
  return { id: n.id, bytes: n.bytes, unpackedBytes: n.unpackedBytes, modelBytes: n.modelBytes };
}

/** The program inside a news server folder. */
export const cliIn = (dir: string) => path.join(dir, 'local', 'dist', 'cli.mjs');

/** Message and next step for `news_server_unsupported`. */
export const NEWS_SERVER_UNSUPPORTED = ['Intel Macs cannot run this news server.', 'Use the Mera News server, or connect one on another computer.'] as const;

/** The program the current version needs, or null when it is not on this computer. */
export function newsServerCli(app: string, platform: NodeJS.Platform = process.platform): string | null {
  const paths = appPaths(app, platform);
  const need = newsServerNeed(paths.current);
  if (!need) return null;
  const cli = cliIn(path.join(paths.newsServer, need.id));
  return fs.existsSync(cli) ? cli : null;
}

export function readLauncherState(app: string, platform: NodeJS.Platform = process.platform): LauncherState {
  const paths = appPaths(app, platform);
  const port = readJson(paths.launcherFile)?.storePort;
  const u = readJson(paths.updateFile);
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  const ns = u?.newsServer as { id?: unknown; bytes?: unknown } | null | undefined;
  return {
    storePort: typeof port === 'number' && Number.isInteger(port) && port > 0 ? port : null,
    ownSources: newsServerCli(app, platform) !== null,
    update: u
      ? {
          current: str(u.current) ?? '',
          latest: str(u.latest),
          failed: str(u.failed),
          checkedAt: typeof u.checkedAt === 'string' || typeof u.checkedAt === 'number' ? u.checkedAt : null,
          newsServer: isId(ns?.id) && isSize(ns.bytes) ? { id: ns.id, bytes: ns.bytes } : null,
        }
      : null,
  };
}

/** In the web plugin's data folder: an AI agent ran the installer or was connected in the first run, so the person has an AI that picks. */
export const AGENT_MARK = 'agent-picks';

export function agentCommand(app: string, platform: NodeJS.Platform = process.platform): { command: string; args: string[] } {
  if (platform === 'win32') {
    const w = path.win32;
    return { command: w.join(app, 'current', 'node', 'node.exe'), args: [w.join(app, 'current', 'server', 'server.cjs'), 'mcp'] };
  }
  return { command: appPaths(app, platform).launcher, args: ['mcp'] };
}

export function pointCurrent(app: string, target: string, platform: NodeJS.Platform = process.platform): void {
  const { current } = appPaths(app, platform);
  if (platform === 'win32') {
    fs.rmSync(current, { recursive: false, force: true });
    fs.symlinkSync(target, current, 'junction');
    return;
  }
  const tmp = `${current}.tmp-${process.pid}`;
  fs.rmSync(tmp, { force: true });
  fs.symlinkSync(target, tmp);
  fs.renameSync(tmp, current);
}

export function readRun(app: string): RunFile | null {
  const r = readJson(appPaths(app).runFile) as Partial<RunFile> | null;
  // kill(0) and kill(-n) reach a process group, so only a positive pid can name the launcher.
  if (!r || !Number.isInteger(r.pid) || (r.pid as number) <= 0 || !Number.isInteger(r.controlPort) || typeof r.token !== 'string') return null;
  try {
    process.kill(r.pid as number, 0);
  } catch (e) {
    // EPERM means the process exists but is not ours.
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') return null;
  }
  return r as RunFile;
}

export async function controlRequest(app: string, method: 'GET' | 'POST', route: string, waitMs = 5000): Promise<unknown> {
  const run = readRun(app);
  if (!run) throw new Error('Mera News is not running.');
  return new Promise((resolve, reject) => {
    // Not fetch: in the pod every fetch is the pod's guard, which refuses the launcher's port.
    const req = http.request(
      { host: '127.0.0.1', port: run.controlPort, path: route, method, agent: false, headers: { authorization: `Bearer ${run.token}` }, signal: AbortSignal.timeout(waitMs) },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('error', reject);
        res.on('end', () => {
          let body: { code?: unknown; message?: unknown; next?: unknown } | null = null;
          try {
            body = JSON.parse(text);
          } catch {
            // no body to read
          }
          if (res.statusCode === 200 && body) return resolve(body);
          const { code, message, next } = body ?? {};
          const refused = typeof code === 'string' && typeof message === 'string' && typeof next === 'string';
          reject(refused ? Object.assign(new Error(message), { code, next }) : new Error(`The launcher answered ${res.statusCode}.`));
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

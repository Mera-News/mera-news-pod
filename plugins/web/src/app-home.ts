// The app home of the one-command install: where the launcher keeps its files, and the few calls
// the bundle makes to the launcher (IPC to the supervisor, its control server, the current link).
// Files are read by path only; a read error gives null or a default, never a throw.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The real fetch, captured before the pod's guard can replace it.
const realFetch = globalThis.fetch;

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
}

export interface LauncherState {
  storePort: number | null;
  ownSources: boolean;
  update: { current: string; latest: string | null; failed: string | null; checkedAt: string | number | null } | null;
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

export function readLauncherState(app: string, platform: NodeJS.Platform = process.platform): LauncherState {
  const paths = appPaths(app, platform);
  const port = readJson(paths.launcherFile)?.storePort;
  const u = readJson(paths.updateFile);
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    storePort: typeof port === 'number' && Number.isInteger(port) && port > 0 ? port : null,
    ownSources: fs.existsSync(path.join(paths.current, 'store', 'local', 'dist', 'cli.mjs')),
    update: u
      ? {
          current: str(u.current) ?? '',
          latest: str(u.latest),
          failed: str(u.failed),
          checkedAt: typeof u.checkedAt === 'string' || typeof u.checkedAt === 'number' ? u.checkedAt : null,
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

export async function controlRequest(app: string, method: 'GET' | 'POST', route: string): Promise<unknown> {
  const run = readRun(app);
  if (!run) throw new Error('Mera News is not running.');
  const res = await realFetch(`http://127.0.0.1:${run.controlPort}${route}`, {
    method,
    headers: { authorization: `Bearer ${run.token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`The launcher answered ${res.status}.`);
  return res.json();
}

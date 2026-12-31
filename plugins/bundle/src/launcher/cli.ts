// The `mera-news` commands a person (or an AI app) runs: open, status, stop, mcp, update, uninstall
// and setup. They talk to the supervisor through its control server and start it when it is not
// running. Standard output carries only what a command answers (the MCP messages, for mcp).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type * as Embed from 'mera-news-pod/embed';
import { runBridge } from '../../../mcp/src/bin/bridge';
import { AGENT_MARK, agentCommand, appPaths, cliIn, controlRequest, installed, newsServerNeed, readLauncherState, readRun, type NewsServerView } from '../../../web/src/app-home';
import { createKeepRunning, systemDeps } from '../../../web/src/keep-running';
import { siteLink } from '../../../web/src/link';
import { isMcp } from '../config';
import { getNewsServer, newsServerView, oldStore, programDir, removing, toNewsError } from './news-server';
import { removeIcon, setup } from './setup';
import { currentVersion } from './update';

const START_WAIT_MS = 60_000;
const STOP_WAIT_MS = 60_000;
export const MAX_LOG_BYTES = 5 * 1024 * 1024;

export type SourceKind = 'mera' | 'own' | 'other';

export interface LauncherStatus {
  running: boolean;
  version: string | null;
  source: SourceKind | null;
  pod: string | null;
  store: string | null;
  update: ReturnType<typeof readLauncherState>['update'];
  ownSources: boolean;
  newsServer: NewsServerView;
}

/** Writes and waits: a pipe on macOS is asynchronous, and the command exits right after. */
const out = (text: string) => new Promise<void>((r) => process.stdout.write(text, () => r()));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const podHomeDir = (env: NodeJS.ProcessEnv = process.env) => env.MERA_POD_HOME || path.join(os.homedir(), '.mera-news-pod');

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Opens a log for appending, emptied first once it is over 5 MB. */
export function openLog(file: string): number {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    if (fs.statSync(file).size > MAX_LOG_BYTES) fs.truncateSync(file, 0);
  } catch {
    // No log yet.
  }
  return fs.openSync(file, 'a');
}

function readPodJson(home: string): { dataServer?: { url?: unknown }; plugins?: { package: string; config?: { port?: number } }[] } | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(home, 'pod.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** pod.json dataServer.url, the one truth about where news comes from. */
export function dataServerUrl(home: string): string | null {
  const url = readPodJson(home)?.dataServer?.url;
  return typeof url === 'string' ? url.replace(/\/+$/, '') : null;
}

export function sourceKind(url: string | null): SourceKind | null {
  if (!url) return null;
  if (/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(url)) return 'own';
  try {
    if (new URL(url).origin === 'https://api.mera.news') return 'mera';
  } catch {
    // Not a web address: someone else's.
  }
  return 'other';
}

/** True while pod.json takes news from the news server the launcher runs. */
export function ownSourcesChosen(app: string): boolean {
  const port = readLauncherState(app).storePort;
  return port !== null && dataServerUrl(podHomeDir()) === `http://127.0.0.1:${port}`;
}

async function launcherStatus(app: string): Promise<LauncherStatus | null> {
  try {
    return (await controlRequest(app, 'GET', '/status')) as LauncherStatus;
  } catch {
    return null;
  }
}

function spawnLauncher(app: string): void {
  const p = appPaths(app);
  const log = openLog(path.join(p.logs, 'launcher.log'));
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const win = process.platform === 'win32';
  // Node will not start a .cmd without a shell; /s keeps the quoted path as it is.
  const [command, args] = win ? [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${p.launcher}" run"`]] : [p.launcher, ['run']];
  spawn(command, args, { detached: true, stdio: ['ignore', log, log], windowsHide: true, windowsVerbatimArguments: win, env }).unref();
  fs.closeSync(log);
}

class Blocked extends Error {}
const blocked = (app: string) =>
  new Blocked(`Mera News is installed, and it is already open in another app, such as an AI app's Mera News extension. Quit that app and Mera News starts here by itself. Then open it with: ${appPaths(app).launcher} open`);

/** Starts Mera News when it is not running, and waits until the pod is ready. */
export async function ensureRunning(app: string): Promise<void> {
  if (!(await launcherStatus(app))) {
    if (!installed(app)) throw new Error(`Mera News is not installed in ${app}.`);
    spawnLauncher(app);
  }
  const until = Date.now() + START_WAIT_MS;
  while (Date.now() < until) {
    const pod = (await launcherStatus(app))?.pod;
    if (pod === 'ready') return;
    if (pod === 'blocked') throw blocked(app);
    await sleep(500);
  }
  throw new Error(`Mera News did not start in a minute. Look at ${path.join(appPaths(app).logs, 'launcher.log')} and pod.log beside it.`);
}

/** Opens the website signed in. MERA_NEWS_OPEN_CMD replaces the browser opener (tests). */
export async function open(app: string): Promise<void> {
  await ensureRunning(app);
  const url = siteLink(path.join(podHomeDir(), 'data', 'plugins', 'web'));
  const given = process.env.MERA_NEWS_OPEN_CMD;
  const [command, args] = given
    ? [given, [url]]
    : process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
        : ['xdg-open', [url]];
  const opened = await new Promise<boolean>((resolve) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.once('error', () => resolve(false));
    child.once('spawn', () => (child.unref(), resolve(true)));
  });
  // The link signs in once and expires in ten minutes, so it is printed only when no browser could take it.
  await out(opened ? 'Mera News is open in your browser.\n' : `Open this link in your browser: ${url}\n`);
}

export async function status(app: string, json: boolean): Promise<void> {
  const s: LauncherStatus = (await launcherStatus(app)) ?? {
    running: false,
    version: null,
    source: sourceKind(dataServerUrl(podHomeDir())),
    pod: null,
    store: null,
    update: readLauncherState(app).update,
    ownSources: readLauncherState(app).ownSources,
    newsServer: newsServerView(app, ownSourcesChosen(app)),
  };
  if (json) return out(`${JSON.stringify(s)}\n`);
  const lines = [s.running ? `Mera News ${s.version} is ${s.pod === 'ready' ? 'running' : 'starting'}.` : 'Mera News is not running. Start it with: mera-news open'];
  const server = s.newsServer;
  // An older version's program can run until the one this version needs is here.
  const older = server.state !== 'downloaded' && ['starting', 'ready'].includes(server.running);
  const missing = server.inUse && server.state !== 'downloaded' && !older;
  const own = older
    ? '. An older version of it runs until the new one is downloaded.'
    : !missing
      ? '.'
      : server.state === 'unsupported'
        ? ', but it does not run on this computer, so there is no new news. Choose another news server on the website.'
        : '. It is missing from this computer, so there is no new news yet. Its sources and news are kept.';
  if (s.source === 'mera') lines.push('News comes from Mera News.');
  else if (s.source === 'own') {
    lines.push(`News comes from your news server${own}`);
    if (s.store === 'failed' && !missing) lines.push(`Your news server is not running. Look at ${path.join(appPaths(app).logs, 'store.log')}.`);
  } else if (s.source === 'other') lines.push(`News comes from ${dataServerUrl(podHomeDir())}.`);
  const mb = (bytes: number) => Math.round(bytes / 1e6);
  const said = {
    unsupported: server.inUse ? null : 'The news server does not run on this computer.',
    not_downloaded: older ? null : 'The news server is not downloaded.',
    downloading: `The news server is downloading: ${mb(server.doneBytes)} of ${mb(server.bytes ?? 0)} MB.`,
    unpacking: 'The news server is being installed.',
    downloaded: server.inUse ? null : 'The news server is downloaded. News does not come from it.',
  }[server.state];
  if (said) lines.push(said);
  if (server.error) lines.push(`${server.error.message} ${server.error.next}`);
  if (server.update && server.update.doneBytes !== null) {
    lines.push(`Mera News ${server.update.version} is being installed. Its news server is downloading: ${mb(server.update.doneBytes)} of ${mb(server.update.bytes)} MB.`);
  } else if (s.update?.latest) {
    // The last try's reason: mera-news update answers when the download starts, so only this can say how it ended.
    const last = s.running ? await controlRequest(app, 'GET', '/update').then((v) => v as { error: string | null }, () => null) : null;
    lines.push(`Mera News ${s.update.latest} is ready to install. ${last?.error ? `The last try failed: ${last.error} ` : ''}Run: mera-news update`);
  }
  return out(`${lines.join('\n')}\n`);
}

/** Asks the supervisor to stop and waits for it to exit. Returns false when it was not running. */
async function stopRunning(app: string): Promise<boolean> {
  const run = readRun(app);
  if (!run) return false;
  try {
    await controlRequest(app, 'POST', '/stop');
  } catch {
    // A run.json whose pid now names another process: nothing of ours to stop.
    return false;
  }
  const until = Date.now() + STOP_WAIT_MS;
  while (alive(run.pid)) {
    if (Date.now() > until) throw new Error('Mera News did not stop in a minute.');
    await sleep(100);
  }
  return true;
}

export async function stop(app: string): Promise<void> {
  await out((await stopRunning(app)) ? 'Mera News stopped.\n' : 'Mera News is not running.\n');
}

/** The stdio MCP server an AI app starts: a bridge to the running pod's mcp plugin. */
export async function mcp(app: string): Promise<void> {
  // The real fetch, in case anything in this process replaces it later.
  const direct = globalThis.fetch;
  await ensureRunning(app);
  const home = podHomeDir();
  const port = readPodJson(home)?.plugins?.find(isMcp)?.config?.port;
  if (!Number.isInteger(port)) throw new Error(`${path.join(home, 'pod.json')} names no port for the assistant tools.`);
  await runBridge({ url: `http://127.0.0.1:${port}/mcp`, home, fetchImpl: direct });
}

export async function update(app: string): Promise<void> {
  if (!readRun(app)) return out('Mera News is not running. Start it with mera-news open, then try again.\n');
  // The launcher asks GitHub before it answers, for up to 10 seconds.
  const r = (await controlRequest(app, 'POST', '/update', 15_000)) as { updating: boolean; version?: string; error?: string };
  await out(r.updating ? `Mera News is updating to ${r.version}. It starts again by itself.\n` : `${r.error ?? 'Mera News is up to date.'}\n`);
}

/** Holds the pod home's lock for a moment: false when another app runs a pod on it. */
function podHomeFree(home: string): boolean {
  const file = path.join(home, 'data', 'pod.lock.db');
  if (!fs.existsSync(file)) return true;
  const pod = require('mera-news-pod/embed') as typeof Embed;
  try {
    pod.acquireLock(file).release();
    return true;
  } catch {
    return false;
  }
}

/** Where a path really is: the installer makes both homes links when the person chose a folder. */
const real = (p: string) => {
  try {
    return fs.realpathSync(p);
  } catch {
    // Not there, or a link to a folder that is gone: then where it led.
    return fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink() ? path.resolve(path.dirname(p), fs.readlinkSync(p)) : p;
  }
};

/**
 * Removes the install once nothing runs: the login entry, the icon, the versions and the launcher's
 * files. The pod home (profile and settings) and the store home (the news server's sources and news) stay unless deleteData.
 * The supervisor calls this too, after it stopped its children and let go of its lock.
 */
export async function removeInstall(app: string, deleteData: boolean): Promise<void> {
  const home = podHomeDir();
  const p = appPaths(app);
  const [realHome, realApp] = [real(home), real(app)];
  const link = (f: string) => !!fs.lstatSync(f, { throwIfNoEntry: false })?.isSymbolicLink();
  // Only the installer's own layout is followed: a link the person made may lead to a folder with more in it.
  const chosen = link(home) && realHome === path.join(realApp, 'my-data');
  if (deleteData && !podHomeFree(home)) throw new Error(`Another app is using ${home}. Quit it, then run the uninstall again.`);
  try {
    await createKeepRunning(systemDeps(home, path.join(__dirname, 'server.cjs'))).turnOff();
  } catch {
    // The login entry runs a launcher that is about to be gone, so it starts nothing.
  }
  removeIcon({ appHome: app, platform: process.platform, home: os.homedir() });
  for (const f of [p.current, p.previous, p.pendingUpdate, p.launcher, p.hidden, p.runFile, p.updateFile, p.launcherFile]) fs.rmSync(f, { force: true });
  // Windows will not delete the folder of a running node.exe: a detached shell removes it once this process is gone.
  const running = path.relative(fs.realpathSync(p.versions), fs.realpathSync(process.execPath)).split(path.sep)[0];
  const inUse = process.platform === 'win32' && running && !running.startsWith('..') && fs.existsSync(p.versions) ? path.join(p.versions, running) : null;
  if (inUse) {
    for (const v of fs.readdirSync(p.versions)) if (path.join(p.versions, v) !== inUse) fs.rmSync(path.join(p.versions, v), { recursive: true, force: true });
  } else fs.rmSync(p.versions, { recursive: true, force: true });
  // The news server is a program, so it goes with or without the data.
  for (const d of [p.newsServer, removing(p.newsServer), removing(p.storeHome)]) fs.rmSync(d, { recursive: true, force: true });
  if (deleteData) {
    // The real folder first, then its link: removing only the link would leave the data behind.
    if (chosen) fs.rmSync(realHome, { recursive: true, force: true });
    for (const d of [home, p.storeHome, p.logs, p.lock, `${p.lock}-journal`, path.join(app, '.DS_Store')]) fs.rmSync(d, { recursive: true, force: true });
    try {
      if (!inUse) fs.rmdirSync(realApp);
    } catch {
      // Something of the person's own is in there: leave it.
    }
    if (link(app)) fs.rmSync(app);
  }
  if (inUse) {
    const target = deleteData ? app : inUse;
    spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"ping -n 3 127.0.0.1 >nul & rmdir /s /q "${target}""`], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: true,
    }).unref();
  }
  // A folder the person linked themselves, or one from before they started over.
  const left = [realHome, path.join(realApp, 'my-data')].find((d) => fs.existsSync(d));
  await out(
    deleteData
      ? left
        ? `Mera News is removed. This data folder is still there: ${left}. Delete it if you do not need it.\n`
        : 'Mera News is removed, with its profile, settings and sources.\n'
      : `Mera News is removed. Your profile and settings are kept in ${realHome}, and your news server's sources and news in ${path.join(realApp, 'store')}. ${chosen ? `To remove them too, delete ${realApp} and the links ${app} and ${home}.` : 'Delete those folders to remove them too.'}\n`,
  );
}

export async function uninstall(app: string, deleteData: boolean): Promise<void> {
  await stopRunning(app);
  await removeInstall(app, deleteData);
}

/**
 * Before the running version is stopped: news that comes from the news server needs the one of the
 * new version, so a failed download leaves the old version running.
 */
async function newsServerFirst(app: string, versionDir: string): Promise<void> {
  const need = newsServerNeed(versionDir);
  if (!need || !currentVersion(app) || !ownSourcesChosen(app) || fs.existsSync(cliIn(programDir(app, need.id))) || oldStore(app, need.id)) return;
  await out('Downloading your news server, which this version needs.\n');
  // A launcher that needs the same one fetches it itself: two processes would delete each other's files.
  if (newsServerNeed(appPaths(app).current)?.id === need.id) {
    let s: NewsServerView | null = null;
    try {
      s = (await controlRequest(app, 'POST', '/news-server/download')) as NewsServerView;
      while (s.state === 'downloading' || s.state === 'unpacking') {
        await sleep(500);
        s = (await controlRequest(app, 'GET', '/news-server')) as NewsServerView;
      }
    } catch {
      // No launcher runs, or it is busy with an update: fetched here.
    }
    if (s?.state === 'downloaded') return;
    if (s?.error) throw new Error(`${s.error.message} ${s.error.next}`);
  }
  try {
    await getNewsServer({ appHome: app, version: path.basename(versionDir), need, platform: process.platform, fetchImpl: fetch });
  } catch (e) {
    const { message, next } = toNewsError(e, app, need);
    throw new Error(`${message} ${next}`);
  }
}

/** The installer's last step: this version, already unpacked under versions/, becomes the current one. */
export async function runSetup(app: string, args: string[]): Promise<void> {
  const fresh = !fs.existsSync(path.join(podHomeDir(), 'pod.json'));
  const versionDir = path.dirname(__dirname);
  await newsServerFirst(app, versionDir);
  await setup({ appHome: app, versionDir, platform: process.platform, home: os.homedir(), icon: !args.includes('--no-icon'), desktopIcon: args.includes('--desktop-icon') });
  // Not in a terminal: an AI agent runs the installer. The first-run pages then leave out the steps the agent takes over.
  // install.ps1 says it itself: PowerShell can put a pipe between a person's window and this program.
  const agent = !process.stdout.isTTY && !args.includes('--terminal');
  const web = path.join(podHomeDir(), 'data', 'plugins', 'web');
  if (agent || fresh) fs.mkdirSync(web, { recursive: true, mode: 0o700 });
  if (agent) fs.writeFileSync(path.join(web, AGENT_MARK), '', { mode: 0o600 });
  // Without a saved step, the first fact an agent saves would count as a finished setup before a news source is chosen.
  if (fresh) fs.writeFileSync(path.join(web, 'first-run.json'), '{"step":"welcome"}', { mode: 0o600 });
  if (!args.includes('--no-open')) {
    try {
      await open(app);
    } catch (e) {
      if (!(e instanceof Blocked)) throw e;
      await out(`${e.message}\n`); // installed fine; only the first open waits on the other app
    }
  } else await out('Mera News is installed. Open it with: mera-news open\n');
  if (agent) {
    const { command, args: rest } = agentCommand(app);
    await out(`To use Mera News from an AI agent too, add this MCP server to it: ${[command, ...rest].map((s) => (/\s/.test(s) ? `"${s}"` : s)).join(' ')}\n`);
  }
}

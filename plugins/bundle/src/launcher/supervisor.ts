// `mera-news run`, the supervisor: one per app home (launcher.lock.db). It runs the pod as a child
// (server.cjs serve), runs the store as a second child while pod.json points at it, restarts a
// crashed child, answers the control server, and checks for updates. Exit 75 asks the fixed
// launcher to run it again (after an update switch or a failed trial).
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type * as Embed from 'mera-news-pod/embed';
import { appHome, appPaths, cliIn, newsServerCli, newsServerNeed, readLauncherState, type NewsServerNeed, type NewsServerView } from '../../../web/src/app-home';
import { alive, dataServerUrl, openLog, ownSourcesChosen, podHomeDir, removeInstall, sourceKind } from './cli';
import { startControl } from './control';
import { carriedStore, faultOf, getNewsServer, newsError, newsServerView, oldStore, programDir, readEvery, removeNewsServer, saveEvery, sweepNewsServer, toNewsError, type Live } from './news-server';
import { checkForUpdate, currentVersion, downloadVersion, noteRunning, switchTo, trialFailed, trialPassed, trialPending, updateFailure, FetchError } from './update';

declare const __MERA_NEWS_VERSION__: string;
/** Set by the build from manifest.json. */
export const VERSION = typeof __MERA_NEWS_VERSION__ === 'string' ? __MERA_NEWS_VERSION__ : '0.0.0';

const RESTART_BACKOFF_MS = [5_000, 30_000, 60_000];
const TRIAL_MS = 90_000;
const STORE_READY_MS = Number(process.env.MERA_NEWS_STORE_READY_MS) || 30_000;
const POD_STOP_MS = 30_000;
const STORE_STOP_MS = 10_000;
const FIRST_CHECK_MS = 60_000;
const CHECK_EVERY_MS = 24 * 60 * 60_000;
/** A download Mera News started itself is tried again for these, after these waits. */
const RETRIED = ['news_server_offline', 'news_server_cut', 'news_server_release'];
const RETRY_MS = process.env.MERA_NEWS_RETRY_MS ? [Number(process.env.MERA_NEWS_RETRY_MS)] : [60_000, 5 * 60_000, 15 * 60_000];
export const RELAUNCH = 75;

type PodState = 'starting' | 'ready' | 'blocked' | 'waiting' | 'stopped';
type StoreState = NewsServerView['running'];

const log = (line: string) => console.error(`${new Date().toISOString()} ${line}`);
const oneLine = (e: unknown) => String((e as Error)?.message ?? e).split('\n')[0];
const exec = promisify(execFile);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function writePrivate(file: string, text: string): void {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

/** The last 4 KB written to `file` after byte `from`. */
function writtenSince(file: string, from: number): string {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      const at = Math.max(from, size - 4096);
      const buf = Buffer.alloc(Math.max(0, size - at));
      fs.readSync(fd, buf, 0, buf.length, at);
      return buf.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

/** Resolves true once the child exits, false when it is still running after ms. */
function exited(child: ChildProcess, ms: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), ms);
    child.once('exit', () => (clearTimeout(t), resolve(true)));
  });
}

/** A store left by a supervisor that died (its own IPC drop normally ends it). Only a run.json from since this boot: an older pid may name anything now. */
function killStaleStore(runFile: string): void {
  try {
    const stat = fs.statSync(runFile);
    if (stat.mtimeMs < Date.now() - os.uptime() * 1000) return;
    const r = JSON.parse(fs.readFileSync(runFile, 'utf8')) as { pid?: unknown; storePid?: unknown };
    const pidDead = !Number.isInteger(r.pid) || r.pid === process.pid || !alive(r.pid as number);
    if (pidDead && Number.isInteger(r.storePid) && (r.storePid as number) > 0 && alive(r.storePid as number)) {
      process.kill(r.storePid as number, 'SIGKILL');
      log('Stopped the news server a previous run left behind.');
    }
  } catch {
    // No run.json, or one that names nothing.
  }
}

export async function run(): Promise<void> {
  const app = appHome();
  const paths = appPaths(app);
  const platform = process.platform;
  fs.mkdirSync(paths.logs, { recursive: true });
  const pod = require('mera-news-pod/embed') as typeof Embed;
  let lock: { release(): void };
  try {
    lock = pod.acquireLock(paths.lock);
  } catch (error) {
    if (!/another pod is running/.test(oneLine(error))) throw error;
    console.error('Mera News is already running.');
    process.exit(0);
  }
  killStaleStore(paths.runFile);
  // What an interrupted download or removal left. On trial, a passed trial does it.
  if (!trialPending(app)) sweepNewsServer(app);
  const podHome = podHomeDir();
  const token = randomBytes(32).toString('hex');
  const env = (extra: NodeJS.ProcessEnv = {}) => {
    const e: NodeJS.ProcessEnv = { ...process.env, ...extra };
    delete e.NODE_OPTIONS;
    return e;
  };

  let podChild: ChildProcess | null = null;
  let storeChild: ChildProcess | null = null;
  let podState: PodState = 'stopped';
  let storeState: StoreState = 'off';
  let podFails = 0;
  let storeFails = 0;
  let storeRetry: NodeJS.Timeout | undefined;
  let startedAt: string | null = null;
  let fault: NewsServerView['fault'] = null;
  let deleted: number | null = null;
  /** What was asked of the news server and is not done yet. */
  const asked: NonNullable<NewsServerView['doing']>[] = [];
  let stopping = false;
  const stoppedOnPurpose = new WeakSet<ChildProcess>();
  const timers = new Set<NodeJS.Timeout>();
  const later = (ms: number, fn: () => void) => {
    const t = setTimeout(() => (timers.delete(t), fn()), ms);
    timers.add(t);
    return t;
  };
  let readyWaiters: (() => void)[] = [];
  // Starts, restarts and the update run one at a time.
  let chain: Promise<void> = Promise.resolve();
  const queue = (fn: () => Promise<void>) =>
    (chain = chain.then(() => (stopping ? undefined : fn())).catch((e) => log(`Mera News hit a problem: ${oneLine(e)}`)));

  let controlPort = 0;
  const writeRun = () =>
    writePrivate(paths.runFile, `${JSON.stringify({ pid: process.pid, version: VERSION, controlPort, token, storePid: storeChild?.pid ?? null })}\n`);

  // --- The store: runs while pod.json points at http://127.0.0.1:<storePort>.

  const storeWanted = () => ownSourcesChosen(app);

  async function storeReady(port: number, child: ChildProcess, ms: number): Promise<boolean> {
    const until = Date.now() + ms;
    while (Date.now() < until && !stopping && child.exitCode === null && child.signalCode === null) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health/ready`, { redirect: 'error', signal: AbortSignal.timeout(2000) });
        await res.body?.cancel();
        if (res.ok) return true;
      } catch {
        // Not listening yet.
      }
      await sleep(250);
    }
    return false;
  }

  /** This version's program, else the one an older version carried, run where it is until this version's is here. */
  function storeCli(): string | null {
    const carried = newsServerNeed(paths.current) && carriedStore(app);
    return newsServerCli(app) ?? (carried ? cliIn(carried) : null);
  }

  /** After a crash or a failed set up: 5, 30, then every 60 s. */
  function startStoreLater(what: string): void {
    const wait = RESTART_BACKOFF_MS[Math.min(storeFails++, RESTART_BACKOFF_MS.length - 1)];
    log(`${what}; trying again in ${wait / 1000} s.`);
    clearTimeout(storeRetry);
    storeRetry = later(wait, () => queue(async () => (storeWanted() ? startStore() : undefined)));
  }

  async function startStore(): Promise<void> {
    if (storeChild) return;
    const port = readLauncherState(app).storePort!;
    const need = newsServerNeed(paths.current);
    const cli = storeCli();
    fault = null;
    if (!cli) {
      storeState = need ? 'waiting' : 'failed';
      log(need ? 'Your news server is not on this computer yet, so there is no new news until it is.' : 'This version of Mera News has no news server for this computer, so no news can come from one.');
      return;
    }
    const storeLog = path.join(paths.logs, 'store.log');
    const fd = openLog(storeLog);
    // Only what this start writes may say why it ended.
    const from = fs.fstatSync(fd).size;
    try {
      // A new store home gets the small embedding model; the hand-run store keeps its own default.
      if (!fs.existsSync(paths.storeHome) || fs.readdirSync(paths.storeHome).length === 0) {
        try {
          await exec(process.execPath, [cli, 'config', 'set', 'embedder.model', 'e5-small', '--home', paths.storeHome], { env: env(), windowsHide: true });
        } catch (e) {
          // The pod still starts: its website is where the person changes the source back.
          storeState = 'failed';
          fault = faultOf(String((e as { stdout?: unknown }).stdout ?? ''));
          startStoreLater(`Your news server could not be set up: ${oneLine(e)}`);
          return;
        }
      }
      if (stopping) return;
      const every = readEvery(app);
      // Without --every it fetches neither at start nor by itself.
      const child = spawn(process.execPath, [cli, 'serve', '--home', paths.storeHome, '--port', String(port), ...(every === null ? [] : ['--every', String(every)])], {
        stdio: ['ignore', fd, fd, 'ipc'],
        env: env(),
        windowsHide: true,
      });
      storeChild = child;
      storeState = 'starting';
      startedAt = new Date().toISOString();
      writeRun();
      child.once('exit', (code, signal) => {
        if (storeChild === child) storeChild = null;
        if (stoppedOnPurpose.has(child) || stopping) return;
        storeState = 'failed';
        startedAt = null;
        fault = faultOf(writtenSince(storeLog, from));
        writeRun();
        startStoreLater(`Your news server stopped (${signal ?? code})`);
      });
      const answered = () => {
        if (storeChild !== child || stoppedOnPurpose.has(child)) return;
        storeState = 'ready';
        storeFails = 0;
      };
      if (await storeReady(port, child, STORE_READY_MS)) answered();
      else if (storeChild === child) {
        log(`Your news server did not answer in ${STORE_READY_MS / 1000} s. Look at ${storeLog}.`);
        // The pod is not held up any longer, but a slow start still ends as ready.
        void storeReady(port, child, Infinity).then((ok) => ok && answered());
      }
    } finally {
      fs.closeSync(fd);
    }
  }

  async function stopStore(): Promise<void> {
    const child = storeChild;
    clearTimeout(storeRetry);
    storeState = 'off';
    startedAt = null;
    if (!child) return;
    stoppedOnPurpose.add(child);
    // The store finishes its running fetch and exits when its channel closes.
    if (child.connected) child.disconnect();
    if (!(await exited(child, STORE_STOP_MS))) {
      child.kill('SIGKILL');
      await exited(child, 5_000);
    }
    if (storeChild === child) storeChild = null;
    if (!stopping) writeRun();
  }

  async function restartStore(): Promise<void> {
    await stopStore();
    if (storeWanted()) await startStore();
  }

  /** Deletes while the server is stopped, so nothing writes beside it; then it starts again. */
  async function deleteOld(days: number): Promise<void> {
    await stopStore();
    const cli = storeCli();
    let failed: NewsServerView['fault'] = null;
    // No news yet: opening the store would fill its folder, and a new one then gets the large search model.
    if (cli && !fs.existsSync(path.join(paths.storeHome, 'news.db'))) deleted = 0;
    else if (cli) {
      try {
        const { stdout } = await exec(process.execPath, [cli, 'prune', '--older-than', String(days), '--home', paths.storeHome, '--json'], { env: env(), windowsHide: true });
        deleted = (JSON.parse(stdout) as { removed: number }).removed;
      } catch (e) {
        const why = faultOf(String((e as { stdout?: unknown }).stdout ?? ''));
        if (why?.code === 'no_ingest_yet') deleted = 0;
        else {
          failed = why ?? { code: 'error', message: null };
          log(`Old news was not deleted: ${why?.message ?? oneLine(e)}`);
        }
      }
    }
    if (storeWanted()) await startStore();
    // A server that then did not start says why itself.
    if (failed && storeState !== 'failed') fault = failed;
  }

  /** Runs after the reply is sent, one at a time with the starts: the pod is left running. */
  function asksStore(what: NonNullable<NewsServerView['doing']>, fn: () => Promise<void>): void {
    asked.push(what);
    void queue(async () => {
      try {
        await fn();
      } finally {
        asked.splice(asked.indexOf(what), 1);
      }
    });
  }

  // --- The pod.

  function spawnPod(): void {
    const fd = openLog(path.join(paths.logs, 'pod.log'));
    const child = spawn(process.execPath, [path.join(paths.current, 'server', 'server.cjs'), 'serve'], {
      stdio: ['ignore', fd, fd, 'ipc'],
      env: env({ MERA_NEWS_LAUNCHER: '1', MERA_NEWS_APP_HOME: app, MERA_POD_WEB: 'true' }),
      windowsHide: true,
    });
    fs.closeSync(fd);
    podChild = child;
    podState = 'starting';
    child.on('message', (m: unknown) => onPodMessage(m));
    // A send on a channel the child closed emits 'error'; the exit handler deals with the child.
    child.on('error', (e) => log(`The pod: ${oneLine(e)}`));
    child.once('exit', (code, signal) => {
      if (podChild === child) {
        podChild = null;
        podState = 'stopped';
      }
      if (stoppedOnPurpose.has(child) || stopping) return;
      podState = 'waiting';
      const wait = RESTART_BACKOFF_MS[Math.min(podFails++, RESTART_BACKOFF_MS.length - 1)];
      log(`Mera News stopped (${signal ?? code}); starting it again in ${wait / 1000} s. Look at ${path.join(paths.logs, 'pod.log')}.`);
      later(wait, () => queue(startPod));
    });
  }

  /** Reads pod.json, starts or stops the store to match it, then starts the pod. */
  async function startPod(): Promise<void> {
    if (podChild) return;
    if (storeWanted()) await startStore();
    else await stopStore();
    if (!stopping) spawnPod();
  }

  async function stopPod(): Promise<void> {
    const child = podChild;
    if (!child) return;
    stoppedOnPurpose.add(child);
    if (child.connected) child.send({ meraNews: 'stop' }, () => {});
    if (!(await exited(child, POD_STOP_MS))) {
      child.kill('SIGKILL');
      await exited(child, 5_000);
    }
    if (podChild === child) {
      podChild = null;
      podState = 'stopped';
    }
  }

  const restart = () =>
    queue(async () => {
      await stopPod();
      await startPod();
    });

  function podReady(ms: number): Promise<boolean> {
    if (podState === 'ready') return Promise.resolve(true);
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), ms);
      readyWaiters.push(() => (clearTimeout(t), resolve(true)));
    });
  }

  // --- The news server: a download of its own, one at a time.

  let job: (NonNullable<Live['job']> & { abort: AbortController; done: Promise<boolean> }) | null = null;
  /** Settles when the last job, a cancelled one too, has cleaned up. */
  let lastDone: Promise<unknown> = Promise.resolve();
  let failure: NewsServerView['error'] = null;
  /** The version being installed, how far its download is, and why the last one asked for failed. */
  let updating: string | null = null;
  let updateBytes: { doneBytes: number; bytes: number | null } = { doneBytes: 0, bytes: null };
  let updateError: string | null = null;
  let fetchedByItself = false;
  let tries = 0;
  let retry: NodeJS.Timeout | undefined;
  const doing = () => (asked.includes('deleting') ? 'deleting' : (asked[0] ?? null));
  const view = () => newsServerView(app, storeWanted(), { job, error: failure, running: storeState, startedAt, doing: doing(), deleted, fault });
  const refuseWhileUpdating = () => {
    if (updating || trialPending(app)) throw newsError('news_server_updating');
  };

  /** Copies or downloads the news server `need` names; `update` when a Mera News update waits for it. */
  function fetchNewsServer(version: string, need: NewsServerNeed, update = false) {
    clearTimeout(retry);
    failure = null;
    const abort = new AbortController();
    const j = { phase: 'downloading' as 'downloading' | 'unpacking', doneBytes: 0, update, version, need, abort, done: Promise.resolve(false) };
    job = j;
    j.done = lastDone
      .then(() => {
        abort.signal.throwIfAborted();
        return getNewsServer({ appHome: app, version, need, platform, fetchImpl: fetch, signal: abort.signal, onBytes: (n) => (j.doneBytes += n), onUnpack: () => (j.phase = 'unpacking') });
      })
      .then(
        () => true,
        (e) => {
          if (abort.signal.aborted) return false;
          const { code, message, next } = toNewsError(e, app, need);
          failure = { code, message, next };
          log(`The news server was not downloaded: ${message} (${oneLine(e)})`);
          return false;
        },
      )
      .finally(() => {
        if (job === j) job = null;
      });
    lastDone = j.done;
    return j;
  }

  /** The news server of the running version, asked for or needed. */
  function download(): void {
    const need = newsServerNeed(paths.current);
    const version = currentVersion(app);
    if (!need || !version) return;
    const j = fetchNewsServer(version, need);
    void j.done.then((ok) => {
      if (!storeWanted()) return;
      if (ok) {
        tries = 0;
        // A copy made while the same program runs is used from the next start. Otherwise the pod starts
        // again after its news server: it asks what that can do only at boot.
        if (storeChild && oldStore(app, need.id)) return;
        void queue(async () => {
          await restartStore();
          await stopPod();
          await startPod();
        });
      } else if (!j.abort.signal.aborted && failure && RETRIED.includes(failure.code)) again();
    });
  }

  const again = (): void => {
    retry = later(RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)], () => (updating ? again() : fetchByItself()));
  };

  /** Without a click only for news that already comes from the news server, and never during a trial. */
  function fetchByItself(): void {
    if (stopping || updating || job || trialPending(app) || !storeWanted() || newsServerCli(app)) return;
    fetchedByItself = true;
    download();
  }

  // --- Leaving.

  /** Stops everything this process runs and lets go of the lock. */
  async function halt(): Promise<void> {
    stopping = true;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    clearInterval(checkTimer);
    await control.close();
    job?.abort.abort();
    await lastDone;
    await stopPod();
    await stopStore();
    lock.release();
    fs.rmSync(paths.runFile, { force: true });
  }

  let leaving = false;
  async function shutdown(code: number): Promise<void> {
    if (leaving) return;
    leaving = true;
    await halt();
    process.exit(code);
  }

  async function uninstall(deleteData: boolean): Promise<void> {
    if (leaving) return;
    leaving = true;
    await halt();
    try {
      await removeInstall(app, deleteData);
    } catch (e) {
      log(`Mera News could not be removed: ${oneLine(e)}`);
    }
    process.exit(0);
  }

  // --- Updates.

  const latest = () => readLauncherState(app).update?.latest ?? null;

  /** A newer news server is fetched before the switch, on a computer that has the program now or runs an older one. */
  async function newsServerFor(v: string): Promise<boolean> {
    const need = newsServerNeed(path.join(paths.versions, v));
    if (!need || (view().state !== 'downloaded' && !storeChild) || fs.existsSync(cliIn(programDir(app, need.id)))) return true;
    if (await fetchNewsServer(v, need, true).done) return true;
    log(`Mera News ${v} is not installed yet, because its news server is not here. Run mera-news update to try again.`);
    return false;
  }

  /** The downloads run outside the queue, so a child that stops meanwhile is started again. */
  async function applyUpdate(v: string): Promise<void> {
    // A download already running ends first, so what it brought counts.
    await lastDone;
    updateBytes = { doneBytes: 0, bytes: null };
    try {
      await downloadVersion({ appHome: app, version: v, platform, fetchImpl: fetch, onSize: (n) => (updateBytes.bytes = n), onBytes: (n) => (updateBytes.doneBytes += n) });
    } catch (e) {
      updateError = updateFailure(e);
      log(`The update to Mera News ${v} could not be downloaded: ${oneLine(e)}`);
      return;
    }
    if (leaving) return;
    if (!(await newsServerFor(v))) {
      updateError = 'The news server for the new version could not be downloaded.';
      return;
    }
    await queue(async () => {
      if (leaving) return;
      leaving = true;
      await halt();
      switchTo(app, v, platform);
      log(`Starting Mera News ${v}.`);
      process.exit(RELAUNCH);
    });
  }

  /** One at a time: asked again, the running one goes on. */
  function askUpdate(): { updating: boolean; version?: string } {
    const v = updating ?? latest();
    if (!v) return { updating: false };
    if (!updating) {
      updating = v;
      updateError = null;
      void applyUpdate(v)
        .catch((e) => {
          updateError = updateFailure(e);
          log(`Mera News hit a problem: ${oneLine(e)}`);
        })
        .finally(() => (updating = null));
    }
    return { updating: true, version: v };
  }

  /** null once the check is recorded, else why it could not be made, in a sentence. */
  const check = () =>
    checkForUpdate({ appHome: app, version: VERSION, platform, fetchImpl: fetch }).then(
      () => null,
      (e) => {
        log(`The update check failed: ${oneLine(e)}`);
        return e instanceof FetchError && e.kind === 'offline' ? updateFailure(e) : 'GitHub could not say whether there is a new version. Try again later.';
      },
    );

  /** Someone asked by name: the last check can be a day old, or not made yet, so it is made first. */
  async function updateNow() {
    const failure = updating ? null : await check();
    const answer = askUpdate();
    return !answer.updating && failure ? { ...answer, error: failure } : answer;
  }
  let checkTimer: NodeJS.Timeout | undefined;
  later(FIRST_CHECK_MS, () => {
    void check();
    checkTimer = setInterval(check, CHECK_EVERY_MS);
  });

  function onPodMessage(m: unknown): void {
    const msg = (m ?? {}) as { meraNews?: unknown; deleteData?: unknown };
    switch (msg.meraNews) {
      case 'ready':
        podState = 'ready';
        podFails = 0;
        for (const w of readyWaiters) w();
        readyWaiters = [];
        if (!fetchedByItself) fetchByItself();
        return;
      case 'blocked': // another app (an AI app's extension) holds the pod home; the pod takes over when it quits
        podState = 'blocked';
        return;
      case 'restart':
        return void restart();
      case 'update':
        return void askUpdate();
      case 'uninstall':
        return void uninstall(msg.deleteData === true);
    }
  }

  const control = await startControl(token, {
    status: () => {
      const state = readLauncherState(app);
      return { running: true, version: VERSION, source: sourceKind(dataServerUrl(podHome)), pod: podState, store: storeState, update: state.update, ownSources: state.ownSources, newsServer: view() };
    },
    newsServer: view,
    downloadNewsServer: () => {
      if (!newsServerNeed(paths.current)) throw newsError('news_server_unsupported');
      refuseWhileUpdating();
      if (view().state === 'not_downloaded') download();
      return view();
    },
    cancelNewsServer: () => {
      fetchedByItself = true; // No more tries until Download or the next start.
      clearTimeout(retry);
      failure = null;
      job?.abort.abort();
      job = null;
      return view();
    },
    removeNewsServer: async (deleteData) => {
      if (!job) await lastDone; // A cancelled download still cleans up.
      if (storeWanted() || storeChild || asked.length) throw newsError('news_server_in_use');
      refuseWhileUpdating();
      if (job) throw newsError('news_server_downloading');
      clearTimeout(retry);
      failure = null;
      void removeNewsServer(app, deleteData);
      return view();
    },
    newsServerSettings: (everyMinutes) => {
      refuseWhileUpdating();
      const changed = readEvery(app) !== everyMinutes;
      saveEvery(app, everyMinutes);
      // Setup saves this before the switch, so nothing may start then; and the same value again cuts no fetch.
      if (storeWanted() && (changed || !storeChild)) asksStore('restarting', restartStore);
      return view();
    },
    restartNewsServer: () => {
      refuseWhileUpdating();
      if (!storeWanted()) throw newsError('news_server_not_in_use');
      asksStore('restarting', restartStore);
      return view();
    },
    deleteOldNews: (days) => {
      refuseWhileUpdating();
      if (!storeWanted()) throw newsError('news_server_not_in_use');
      if (!asked.includes('deleting')) asksStore('deleting', () => deleteOld(days));
      return view();
    },
    stop: () => void shutdown(0),
    restart: () => void restart(),
    update: updateNow,
    updateState: () => ({
      updating: updating ? { version: updating, ...(job?.update ? { doneBytes: job.doneBytes, bytes: job.need.bytes } : updateBytes) } : null,
      error: updateError,
    }),
    uninstall: (deleteData) => void uninstall(deleteData),
  });
  controlPort = control.port;
  writeRun();
  process.once('SIGTERM', () => void shutdown(0));
  process.once('SIGINT', () => void shutdown(0));
  log(`Mera News ${VERSION} is starting.`);

  noteRunning(app, VERSION);
  void queue(startPod);
  const trial = trialPending(app);
  if (trial) {
    if (await podReady(TRIAL_MS)) {
      trialPassed(app);
      sweepNewsServer(app);
      log(`Mera News ${trial} started, so it stays.`);
      fetchByItself();
    } else if (!leaving) {
      log(`Mera News ${trial} did not start in ${TRIAL_MS / 1000} s, so the previous version comes back.`);
      trialFailed(app, platform);
      await shutdown(RELAUNCH);
    }
  }
}

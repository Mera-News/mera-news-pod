// The one program an AI app starts. It runs the pod for this home, or finds the one already running,
// and relays the app's standard input and output to the pod's mcp plugin. Standard output carries
// only MCP messages, so every log line goes to standard error, set before the pod loads.
console.log = console.info = console.debug = console.error;

import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type * as Embed from 'mera-news-pod/embed';
// The bridge is bundled from source with this file, so the mcp package need not be built first.
import { runBridge } from '../../mcp/src/bin/bridge';
import { mcpDataDir, NEWS_ROUTING_HINT, sessionHint } from '../../mcp/src/digest';
import { appHome, installed, supervised } from '../../web/src/app-home';
import { createKeepRunning, logFile, systemDeps } from '../../web/src/keep-running';
import { appKeyBelongs, ensureConfig } from './config';
import * as cli from './launcher/cli';
import { run, VERSION } from './launcher/supervisor';

const START_TIMEOUT_MS = 30_000;

const oneLine = (error: unknown) => String((error as Error)?.message ?? error).split('\n')[0];
const LOCK_RETRY_MS = 10_000;
const MAX_LOG_BYTES = 5 * 1024 * 1024;

/** An app can hand over an unset setting as quoting debris or a template: treat that as no key, so secrets.json applies. */
function dropDebrisKey() {
  const given = process.env.MERA_POD_DATA_API_KEY;
  if (given !== undefined && (given.trim().length < 16 || /["'\s]|\$\{/.test(given))) delete process.env.MERA_POD_DATA_API_KEY;
}

/** pod.json may name another server than the one the app's key is for: it must never be sent there. */
function dropForeignKey(home: string) {
  if (process.env.MERA_POD_DATA_API_KEY === undefined || appKeyBelongs(cli.dataServerUrl(home), process.env)) return;
  delete process.env.MERA_POD_DATA_API_KEY;
  console.error('The news key from your AI app was not used, because pod.json names another news server. Set News server address in the app too.');
}

async function listening(port: number, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const open = await new Promise<boolean>((resolve) => {
      const socket = net.connect(port, '127.0.0.1');
      socket.once('connect', () => resolve(socket.end() && true));
      socket.once('error', () => resolve(false));
    });
    if (open) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

async function main(): Promise<void> {
  // Installed with the one command, the launcher runs the pod: an app only connects to it.
  if (installed(appHome())) {
    await cli.mcp(appHome());
    process.exit(0);
  }
  dropDebrisKey();
  // The pod replaces the global fetch with its guard, which refuses loopback; the bridge keeps the real one.
  const direct = globalThis.fetch;
  const pod = require('mera-news-pod/embed') as typeof Embed;
  const home = pod.podHome();
  const port = await ensureConfig(home, __dirname);
  dropForeignKey(home);
  // "Keep Mera News running" names a server.cjs; an update can remove it, so point the agent here.
  await createKeepRunning(systemDeps(home, path.join(__dirname, 'server.cjs'))).refresh();

  let running: Embed.Pod | undefined;
  try {
    const cfg = pod.loadConfig(home);
    for (const line of await pod.probe(cfg)) console.error(line);
    running = await pod.boot({ home, createServices: pod.createServices, sink: (_level, line) => console.error(line) });
  } catch (error) {
    // Another app (or a terminal) already runs the pod for this home: relay to that one.
    if (/another pod is running/.test(oneLine(error))) console.error('A pod is already running for this home, so this connects to it.');
    else console.error(error instanceof pod.ConfigError ? error.message : oneLine(error));
  }
  const stop = async () => {
    await running?.stop().catch(() => {});
    process.exit(0);
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);

  if (!(await listening(port, START_TIMEOUT_MS))) console.error(`Nothing answers on port ${port}. Check the lines above.`);
  // The bridge returns when the app closes standard input, which is when the app is done with us.
  await runBridge({ url: `http://127.0.0.1:${port}/mcp`, home, fetchImpl: direct });
  await stop();
}

/**
 * `server.cjs serve`, what "Keep Mera News running" starts: the pod and its plugins for this home,
 * with no stdio bridge, until a stop signal. Nothing is written to standard output. While an app
 * holds the home, it waits and tries again, so it takes over when that app quits.
 */
async function serve(): Promise<void> {
  dropDebrisKey();
  const pod = require('mera-news-pod/embed') as typeof Embed;
  const home = pod.podHome();
  // launchd appends to one log file; start it again once it is large, since nothing else trims it.
  try {
    if (fs.statSync(logFile(home)).size > MAX_LOG_BYTES) fs.truncateSync(logFile(home), 0);
  } catch {
    // No log yet.
  }
  // Under the launcher the website is part of Mera News, and pod.json alone says where news comes
  // from: an inherited "News server address" must never move it. The LaunchAgent has no app
  // settings, so it never puts back a website the person turned off.
  const launcher = supervised();
  await ensureConfig(home, __dirname, launcher ? { ...process.env, MERA_NEWS_DATA_SERVER_URL: undefined } : process.env, { addWeb: launcher });
  dropForeignKey(home);
  // Each failed boot leaves the pod's fetch guard installed; the next try must start from the real fetch.
  const realFetch = globalThis.fetch;
  let running: Embed.Pod | undefined;
  let timer: NodeJS.Timeout | undefined;
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    clearTimeout(timer);
    await running?.stop().catch(() => {});
    process.exit(0);
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  if (launcher) {
    process.on('message', (m: { meraNews?: unknown } | null) => void (m?.meraNews === 'stop' && stop()));
    process.once('disconnect', () => void stop());
  }
  let said = false;
  while (!stopping && !running) {
    try {
      globalThis.fetch = realFetch;
      running = await pod.boot({ home, createServices: pod.createServices, sink: (_level, line) => console.error(line) });
      console.error('Mera News is running on its own.');
      if (launcher && process.connected) process.send!({ meraNews: 'ready' });
      // Once, after the takeover: a probe on every wait would bill the AI service each time.
      for (const line of await pod.probe(pod.loadConfig(home), realFetch)) console.error(line);
    } catch (error) {
      if (!/another pod is running/.test(oneLine(error))) throw error instanceof pod.ConfigError ? new Error(error.message) : error;
      if (!said) {
        console.error('Mera News is open in an app, so this starts when that app quits.');
        if (launcher && process.connected) process.send!({ meraNews: 'blocked' });
      }
      said = true;
      await new Promise((r) => (timer = setTimeout(r, LOCK_RETRY_MS)));
    }
  }
}

/**
 * `server.cjs session-hint`, for an app's session start hook: the news routing line, then one
 * sentence on the profile or the digest when there is one. It reads two small files the mcp plugin
 * writes and never loads the pod, so it is quick and shows no fact. The home is the pod's own default.
 */
function printSessionHint(): void {
  let line = '';
  try {
    line = sessionHint(mcpDataDir(process.env.MERA_POD_HOME || path.join(os.homedir(), '.mera-news-pod')));
  } catch {
    // A hint is never worth failing a session start.
  }
  process.stdout.write(`${NEWS_ROUTING_HINT}\n${line ? `${line}\n` : ''}`);
}

const [command, ...args] = process.argv.slice(2);
/** The `mera-news` commands; each exits when done. */
const commands: Record<string, () => Promise<void>> = {
  open: () => cli.open(appHome()),
  status: () => cli.status(appHome(), args.includes('--json')),
  stop: () => cli.stop(appHome()),
  mcp: () => cli.mcp(appHome()),
  update: () => cli.update(appHome()),
  uninstall: () => cli.uninstall(appHome(), args.includes('--delete-data')),
  setup: () => cli.runSetup(appHome(), args),
};

const HELP = `Usage: mera-news <command>

  open       Open the website, starting Mera News first if needed.
  status     Say whether it runs, its version and where the news comes from.
  stop       Stop Mera News.
  update     Install the newest version.
  uninstall  Remove Mera News. Add --delete-data to remove your data too.
  mcp        Connect an AI app. The app runs this for you.
`;
/** Writes and then exits: a pipe on macOS is asynchronous. */
const say = (to: NodeJS.WriteStream, text: string, code = 0) => void to.write(text, () => process.exit(code));
const asksHelp = command === 'help' || [command, ...args].some((a) => a === '--help' || a === '-h');

// Always run: a desktop app may start this file in an Electron utility process, where require.main is not this module.
if (command === 'session-hint') printSessionHint();
// Apps start this file with no command, over pipes. Only a person at a terminal has one on standard input.
else if (asksHelp || (!command && process.stdin.isTTY)) say(process.stdout, HELP);
else if (command === '--version' || command === '-v') say(process.stdout, `${VERSION}\n`);
else if (command && Object.hasOwn(commands, command))
  commands[command]().then(
    () => process.exit(0),
    (error) => {
      console.error(oneLine(error));
      process.exit(1);
    },
  );
else if (!command || command === 'serve' || command === 'run')
  (command === 'serve' ? serve() : command === 'run' ? run() : main()).catch((error) => {
    console.error(`Mera News could not start: ${oneLine(error)}`);
    process.exit(1);
  });
else say(process.stderr, `Mera News has no command "${command}".\n${HELP}`, 1);

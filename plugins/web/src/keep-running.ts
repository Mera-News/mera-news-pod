// "Start when my computer starts". Installed with the one command (the launcher file exists), it is
// the system's own login entry for the launcher's supervisor: a LaunchAgent on macOS, a systemd user
// unit on Linux, a Startup shortcut on Windows. Turning it off removes the entry only and never stops
// Mera News. Without the launcher (the extension or plugin alone) it is the older macOS-only
// LaunchAgent that runs this pod home with the bundle's own server.cjs in its serve mode; the app's
// own server.cjs then finds the home locked and only bridges to it. That one needs a Node.js the
// person already has, and says how to get one when there is none.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { appHome, appPaths, installed } from './app-home';
import { NewsError } from './news';

export const LABEL = 'news.mera.pod';
export const MIN_NODE = '22.13.0';
export const NODE_DOWNLOAD = 'https://nodejs.org/en/download';
export const BREW_INSTALL = 'brew install node';
/** The macOS app the installer makes; its executable runs the launcher. */
export const APP_BUNDLE_ID = 'news.mera.app';
export const UNIT = 'mera-news.service';
export const STARTUP_LINK = 'Mera News.lnk';

export interface NodeFound {
  path: string;
  version: string;
}

export interface KeepRunningDeps {
  home: string;
  /** The bundle's server.cjs beside this plugin, or null when the website runs outside the bundle. */
  serverFile: string | null;
  agentsDir: string;
  platform: NodeJS.Platform;
  uid: number;
  /** Every Node.js found, most stable path first. */
  nodes(): Promise<NodeFound[]>;
  hasBrew(): boolean;
  /** `later` runs it a second from now in its own process, so a reply can leave before launchd stops this pod. */
  launchctl(args: string[], later?: boolean): void;
  env: NodeJS.ProcessEnv;
  /** Whether this home's data server takes the key: false only for a clear refusal, null when that cannot be told. */
  keyAccepted(key: string): Promise<boolean | null>;
  /** The person's home folder: the macOS app and the default pod home are under it. */
  userHome: string;
  /** The one-command install's home, and whether its launcher file exists. */
  appHome: string;
  installed(): boolean;
  /** Runs systemctl with these arguments (`--user` included); throws when it fails. */
  systemctl(args: string[]): void;
  /** Writes a Windows shortcut at `file` running `target` with `args`. */
  shortcut(file: string, target: string, args: string): void;
  /** %APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup */
  startupDir: string;
  /** Where systemd looks for user units. */
  unitDir: string;
}

const KEY_CHECK_MS = 5000;

/** Asks the data server named in this home's pod.json one small question with the key. A refusal is HTTP 401 or 403, or GraphQL's UNAUTHENTICATED. */
export async function dataServerTakesKey(home: string, key: string): Promise<boolean | null> {
  try {
    const url = new URL(JSON.parse(fs.readFileSync(path.join(home, 'pod.json'), 'utf8')).dataServer.url);
    const dataPath = url.pathname.replace(/\/+$/, '');
    const res = await fetch(`${url.origin}${dataPath.endsWith('/graphql') ? dataPath : `${dataPath}/graphql`}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key },
      body: JSON.stringify({ query: '{ recentArticleCount }' }),
      // A redirect would carry the key to another address.
      redirect: 'error',
      signal: AbortSignal.timeout(KEY_CHECK_MS),
    });
    if (res.status === 401 || res.status === 403) return false;
    if (!res.ok) return null;
    const body = (await res.json()) as { errors?: { extensions?: { code?: string } }[] };
    if (!body.errors?.length) return true;
    return body.errors.some((e) => e.extensions?.code === 'UNAUTHENTICATED') ? false : null;
  } catch {
    return null;
  }
}

export const atLeast = (version: string, min = MIN_NODE) => {
  const a = version.replace(/^v/, '').split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i];
  return true;
};

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export const logFile = (home: string) => path.join(home, 'logs', 'pod.log');

/** A fingerprint of the code in a server folder. An update changes it, while a running agent keeps the code it loaded. */
export function codeOf(serverDir: string): string {
  const hash = createHash('sha256');
  for (const name of fs.readdirSync(serverDir).filter((n) => n.endsWith('.cjs')).sort()) hash.update(name).update(fs.readFileSync(path.join(serverDir, name)));
  try {
    // The website's files are not .cjs; its build marker changes with them.
    hash.update(fs.readFileSync(path.join(serverDir, 'web', 'BUILD-SOURCE.txt')));
  } catch {
    // No website in this folder.
  }
  return hash.digest('hex');
}
/** The code the agent was last started on, so an app start restarts it once after an update. */
export const startedFile = (home: string) => path.join(home, 'data', 'plugins', 'web', 'agent-code');

/** The LaunchAgent: no secret in it, so it is an ordinary file in ~/Library/LaunchAgents. */
export function plist(node: string, serverFile: string, home: string): string {
  const log = xml(logFile(home));
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(node)}</string>
    <string>${xml(serverFile)}</string>
    <string>serve</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>MERA_POD_HOME</key><string>${xml(home)}</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>${log}</string>
  <key>StandardErrorPath</key><string>${log}</string>
</dict>
</plist>
`;
}

/** The LaunchAgent of the one-command install: the macOS app's executable runs the supervisor, which exits 0 when one already runs. */
export function launcherPlist(executable: string, podHome: string | null): string {
  const env = podHome === null ? '' : `  <key>EnvironmentVariables</key>
  <dict>
    <key>MERA_POD_HOME</key><string>${xml(podHome)}</string>
  </dict>
`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(executable)}</string>
    <string>run</string>
  </array>
${env}  <key>AssociatedBundleIdentifiers</key>
  <array>
    <string>${APP_BUNDLE_ID}</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>10</integer>
</dict>
</plist>
`;
}

const noNewline = (s: string) => {
  if (/[\r\n]/.test(s)) throw new NewsError('not_available', 'A folder Mera News uses has a line break in its name, so it cannot start when you log in.', 'Move Mera News to a folder without one.');
  return s;
};
// systemd unquotes C-style and expands % specifiers in both; only ExecStart= expands $.
const unitQuote = (s: string) => `"${noNewline(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')}"`;
const execQuote = (s: string) => unitQuote(s).replace(/\$/g, '$$$$');

/** The systemd user unit of the one-command install. Enabled, it starts at login; turning it on does not start it now. */
export function unitFile(launcher: string, podHome: string | null): string {
  return `[Unit]
Description=Mera News

[Service]
ExecStart=${execQuote(launcher)} run
Restart=on-failure
RestartSec=10
${podHome === null ? '' : `Environment=${unitQuote(`MERA_POD_HOME=${podHome}`)}\n`}
[Install]
WantedBy=default.target
`;
}

function writeFile(file: string, text: string, mode: number) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, file);
}

export function createKeepRunning(deps: KeepRunningDeps) {
  const file =
    deps.platform === 'linux' ? path.join(deps.unitDir, UNIT) : deps.platform === 'win32' ? path.join(deps.startupDir, STARTUP_LINK) : path.join(deps.agentsDir, `${LABEL}.plist`);
  const secretsFile = path.join(deps.home, 'secrets.json');
  const job = `gui/${deps.uid}/${LABEL}`;
  const supported = deps.platform !== 'darwin' ? 'not_mac' : deps.serverFile ? 'yes' : 'not_bundled';
  const read = () => {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  };
  const app = appPaths(deps.appHome, deps.platform);
  const macExecutable = path.join(deps.userHome, 'Applications', 'Mera News.app', 'Contents', 'MacOS', 'Mera News');
  const defaultPodHome = path.join(deps.userHome, '.mera-news-pod');
  // Named whenever it is not the default, so the entry always finds this home (MERA_POD_HOME set, in practice).
  const envPodHome = deps.home === defaultPodHome ? null : deps.home;
  /** The login entry this install writes for this home. */
  const launcherEntry = () => (deps.platform === 'linux' ? unitFile(app.launcher, envPodHome) : launcherPlist(macExecutable, envPodHome));
  /** The launcher form for this home: the same command, and this pod home named or, when none is named, the default one. */
  const oursLauncher = (text: string) => {
    const homeLine = deps.platform === 'linux' ? `Environment=${unitQuote(`MERA_POD_HOME=${deps.home}`)}` : `<key>MERA_POD_HOME</key><string>${xml(deps.home)}</string>`;
    const forHome = text.includes(homeLine) || (!text.includes('MERA_POD_HOME') && envPodHome === null);
    const command = deps.platform === 'linux' ? `\nExecStart=${execQuote(app.launcher)} run\n` : `<string>${xml(macExecutable)}</string>\n    <string>run</string>`;
    return forHome && text.includes(command);
  };
  /** The serve form, for this home. */
  const oursServe = (text: string) => text.includes('<string>serve</string>') && text.includes(`<key>MERA_POD_HOME</key><string>${xml(deps.home)}</string>`);
  /** Ours: either form, for this home. A LaunchAgent the person wrote under the same name (the pod's guide shows one) is never touched. */
  const ours = (text: string) => oursServe(text) || oursLauncher(text);
  /** Ours, but naming a Node.js that is gone (a version manager's version was removed): launchd cannot start it. Without the launcher, its form cannot start either. */
  const broken = (text: string) => {
    const node = /<key>ProgramArguments<\/key>\s*<array>\s*<string>([^<]*)<\/string>/.exec(text)?.[1];
    return !node || !fs.existsSync(unxml(node)) || oursLauncher(text);
  };
  const availableNow = () => {
    const text = read();
    return supported === 'yes' && text !== null && !ours(text) ? 'other_agent' : supported;
  };

  const readSecrets = (): Record<string, unknown> => {
    try {
      return JSON.parse(fs.readFileSync(secretsFile, 'utf8'));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw new NewsError('secrets_unreadable', `${secretsFile} cannot be read, so Mera News cannot keep running on its own.`, 'Fix or remove the file, then try again.');
    }
  };
  /** The app hands the news key over at each start; on its own the pod reads it from secrets.json. */
  const keyToCopy = () => {
    const given = deps.env.MERA_POD_DATA_API_KEY;
    return !!given && !readSecrets().dataApiKey ? given : null;
  };

  /**
   * The key to put in secrets.json, or null. The app's key is saved when the pod has none, or when
   * the data server refuses the pod's key and accepts the app's (a key changed in the app's settings).
   * Two apps can share a home, so a key that works, or cannot be checked, is never replaced.
   */
  const keyToSave = async (): Promise<string | null> => {
    const given = deps.env.MERA_POD_DATA_API_KEY;
    const stored = readSecrets().dataApiKey;
    if (!given || given === stored) return null;
    if (!stored) return given;
    if (typeof stored !== 'string') return null;
    return (await deps.keyAccepted(stored)) === false && (await deps.keyAccepted(given)) === true ? given : null;
  };
  const saveKey = (key: string) => writeFile(secretsFile, `${JSON.stringify({ ...readSecrets(), dataApiKey: key }, null, 2)}\n`, 0o600);
  const started = () => {
    try {
      return fs.readFileSync(startedFile(deps.home), 'utf8').trim();
    } catch {
      return null;
    }
  };
  const noteStarted = (serverFile: string) => writeFile(startedFile(deps.home), `${codeOf(path.dirname(serverFile))}\n`, 0o600);

  async function node(): Promise<{ node: NodeFound | null; oldNode: string | null }> {
    const found = await deps.nodes();
    return { node: found.find((n) => atLeast(n.version)) ?? null, oldNode: found[0]?.version ?? null };
  }

  async function legacyState() {
    const available = availableNow();
    const on = available === 'yes' && fs.existsSync(file);
    if (available !== 'yes') return { available, on };
    const text = on ? read() : null;
    const n = await node();
    let copiesKey = false;
    try {
      copiesKey = !on && keyToCopy() !== null;
    } catch {
      // turnOn names the unreadable file.
    }
    return {
      available,
      on,
      broken: text !== null && broken(text),
      node: n.node,
      oldNode: n.node ? null : n.oldNode,
      minNode: MIN_NODE.replace(/\.0$/, ''),
      install: deps.hasBrew() ? BREW_INSTALL : null,
      download: NODE_DOWNLOAD,
      copiesKey,
      log: logFile(deps.home),
    };
  }

  async function legacyTurnOn() {
    if (availableNow() !== 'yes') throw new NewsError('not_available', 'Mera News can keep running on its own only on macOS, from the Mera News extension or plugin, and only when no other news.mera.pod LaunchAgent exists.', 'Keep your pod running yourself instead.');
    const current = read();
    if (current !== null && !broken(current)) return legacyState();
    const { node: found } = await node();
    if (!found) throw new NewsError('no_node', `Mera News needs Node.js ${MIN_NODE.replace(/\.0$/, '')} or newer on this Mac to keep running on its own.`, 'Install it, then try again.');
    const key = await keyToSave();
    if (key) saveKey(key);
    fs.mkdirSync(path.dirname(logFile(deps.home)), { recursive: true, mode: 0o700 });
    writeFile(file, plist(found.path, deps.serverFile!, deps.home), 0o644);
    // A job left loaded without its file would refuse the new one.
    try {
      deps.launchctl(['bootout', job]);
    } catch {
      // Not loaded: the usual case.
    }
    try {
      deps.launchctl(['bootstrap', `gui/${deps.uid}`, file]);
    } catch {
      fs.rmSync(file, { force: true });
      throw new NewsError('launchd_refused', 'macOS did not start Mera News.', `Try again. If it keeps failing, look at ${logFile(deps.home)}.`);
    }
    noteStarted(deps.serverFile!);
    return legacyState();
  }

  async function legacyTurnOff() {
    if (availableNow() === 'yes' && fs.existsSync(file)) {
      fs.rmSync(file, { force: true });
      // When this pod is the one launchd runs, stopping it now would cut off this reply.
      deps.launchctl(['bootout', job], true);
    }
    return legacyState();
  }

  /**
   * At an app's start: if the agent names a server.cjs that is gone (an update moved the plugin), or
   * a Node.js that is gone, point it at this one and a Node.js found now, and start it again. One that still exists is left alone, so two apps
   * sharing the home never take the agent from each other. The agent reads its key only from
   * secrets.json, so a key changed in the app's settings is saved there and the agent starts again.
   * An update replaces the agent's files while it keeps running the code it loaded, so it is also
   * started again, once, when those files are not the ones it was last started on. Never throws.
   */
  async function refresh(): Promise<void> {
    try {
      const text = read();
      // The launcher form is the launcher's to keep; an app start without the launcher only tends the serve form.
      if (launcherMode() || supported !== 'yes' || text === null || !oursServe(text)) return;
      const key = await keyToSave();
      const before = key && fs.existsSync(secretsFile) ? fs.readFileSync(secretsFile, 'utf8') : null;
      if (key) saveKey(key);
      const named = /<string>([^<]*server\.cjs)<\/string>/.exec(text)?.[1];
      if (named && fs.existsSync(unxml(named)) && !broken(text)) {
        if (!key && started() === codeOf(path.dirname(unxml(named)))) return;
        try {
          deps.launchctl(['kickstart', '-k', job]);
        } catch (e) {
          // The saved key is what tells the next start there is nothing to do, so put the old file back: the next start then tries again.
          if (key && before === null) fs.rmSync(secretsFile, { force: true });
          else if (key) writeFile(secretsFile, before!, 0o600);
          throw e;
        }
        noteStarted(unxml(named));
        return;
      }
      const { node: found } = await node();
      if (!found) return;
      writeFile(file, plist(found.path, deps.serverFile!, deps.home), 0o644);
      try {
        deps.launchctl(['bootout', job]);
      } catch {
        // Not loaded.
      }
      deps.launchctl(['bootstrap', `gui/${deps.uid}`, file]);
      noteStarted(deps.serverFile!);
    } catch {
      // The next start tries again.
    }
  }

  // --- Installed with the one command: the login entry runs the launcher's supervisor.

  const launcherMode = () => (deps.platform === 'darwin' || deps.platform === 'linux' || deps.platform === 'win32') && deps.installed();
  const launcherLog = path.join(app.logs, 'launcher.log');
  const loadedNow = () => {
    try {
      deps.launchctl(['print', job]);
      return true;
    } catch {
      return false;
    }
  };
  const wscript = path.win32.join(deps.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');

  const launcherAvailable = (): 'yes' | 'no_systemd' | 'other_agent' => {
    if (deps.platform === 'linux') {
      try {
        deps.systemctl(['--user', 'show-environment']);
      } catch {
        return 'no_systemd';
      }
    }
    if (deps.platform === 'win32') return 'yes';
    const text = read();
    return text !== null && !ours(text) ? 'other_agent' : 'yes';
  };
  // A serve-form agent left from before the install counts as off, so turning it on replaces it.
  const launcherOn = () => (deps.platform === 'win32' ? fs.existsSync(file) : oursLauncher(read() ?? ''));

  async function launcherState() {
    const available = launcherAvailable();
    // `app` tells the website this is the one-command install, which runs without any AI app and opens from its icon.
    if (available !== 'yes') return { app: true, available, on: false };
    return {
      app: true,
      available,
      on: launcherOn(),
      broken: false,
      // The launcher brings its own Node.js.
      node: { path: process.execPath, version: process.versions.node } as NodeFound,
      oldNode: null,
      minNode: MIN_NODE.replace(/\.0$/, ''),
      install: null,
      download: NODE_DOWNLOAD,
      copiesKey: false,
      log: launcherLog,
    };
  }

  async function launcherTurnOn() {
    const available = launcherAvailable();
    if (available === 'no_systemd') throw new NewsError('not_available', 'This computer has no systemd user session, so Mera News cannot start when you log in.', 'Start Mera News yourself after you log in.');
    if (available !== 'yes') throw new NewsError('not_available', `A login item you set up yourself already uses the name Mera News needs (${file}), so Mera News leaves it as it is.`, 'Start Mera News yourself after you log in.');
    if (launcherOn()) return launcherState();
    if (deps.platform === 'win32') {
      fs.mkdirSync(deps.startupDir, { recursive: true });
      try {
        deps.shortcut(file, wscript, `"${app.hidden}" run`);
      } catch {
        fs.rmSync(file, { force: true });
        throw new NewsError('startup_refused', 'Windows did not set Mera News to start when you sign in.', 'Try again.');
      }
    } else if (deps.platform === 'linux') {
      writeFile(file, launcherEntry(), 0o644);
      try {
        deps.systemctl(['--user', 'daemon-reload']);
        // Enabled only: Mera News already runs, and a second supervisor would only find it running.
        deps.systemctl(['--user', 'enable', UNIT]);
      } catch {
        fs.rmSync(file, { force: true });
        try {
          deps.systemctl(['--user', 'daemon-reload']);
        } catch {
          // Gone either way at the next login.
        }
        throw new NewsError('startup_refused', 'Linux did not set Mera News to start when you log in.', `Try again. If it keeps failing, look at ${launcherLog}.`);
      }
    } else {
      const previous = read();
      writeFile(file, launcherEntry(), 0o644);
      // Only a serve-form agent is booted out: a launcher-form one still loaded after Off runs this Mera News, and bootout would stop it.
      // shortcut: a serve-form agent being replaced may be the pod answering this request; bootout then ends it before bootstrap, and the new agent first runs at the next login. Upgrade if people turn this on through such a pod.
      if (previous !== null && oursServe(previous)) {
        try {
          deps.launchctl(['bootout', job]);
        } catch {
          // Not loaded.
        }
      }
      try {
        // RunAtLoad starts a second supervisor now, which exits 0 on the launcher lock while one runs.
        deps.launchctl(['bootstrap', `gui/${deps.uid}`, file]);
      } catch {
        // Still loaded from this login (turned off, then on): launchd reads the new file at the next one.
        if (!loadedNow()) {
          fs.rmSync(file, { force: true });
          throw new NewsError('launchd_refused', 'macOS did not set Mera News to start when you log in.', `Try again. If it keeps failing, look at ${launcherLog}.`);
        }
      }
    }
    return launcherState();
  }

  /** Removes the login entry only: Mera News keeps running until it is stopped or the computer restarts. */
  async function launcherTurnOff() {
    if (deps.platform === 'win32') fs.rmSync(file, { force: true });
    else {
      const text = read();
      if (text !== null && ours(text)) {
        if (deps.platform === 'linux') {
          try {
            deps.systemctl(['--user', 'disable', UNIT]);
          } catch {
            // Removing the file is what counts.
          }
        }
        fs.rmSync(file, { force: true });
        if (deps.platform === 'linux') {
          try {
            deps.systemctl(['--user', 'daemon-reload']);
          } catch {
            // systemd reads the folder again at the next login.
          }
        }
      }
    }
    return launcherState();
  }

  const state = () => (launcherMode() ? launcherState() : legacyState());
  const turnOn = () => (launcherMode() ? launcherTurnOn() : legacyTurnOn());
  const turnOff = () => (launcherMode() ? launcherTurnOff() : legacyTurnOff());

  return { state, turnOn, turnOff, refresh, file };
}

const run = promisify(execFile);

/** Node.js on this Mac: Homebrew's and the installer's fixed paths first, then PATH, then this process if it is plain Node. */
async function findNodes(): Promise<NodeFound[]> {
  const candidates = [
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
    ...(process.env.PATH ?? '').split(':').filter((d) => path.isAbsolute(d)).map((d) => path.join(d, 'node')),
    ...(process.versions.electron ? [] : [process.execPath]),
  ];
  const found: NodeFound[] = [];
  for (const c of [...new Set(candidates)]) {
    try {
      if (!fs.statSync(c).isFile()) continue;
      const { stdout } = await run(c, ['--version'], { timeout: 5000, env: {} });
      const version = stdout.trim().replace(/^v/, '');
      if (/^\d+\.\d+\.\d+$/.test(version)) found.push({ path: c, version });
    } catch {
      // Not a working node.
    }
  }
  return found;
}

export function systemDeps(home: string, serverFile: string): KeepRunningDeps {
  return {
    home,
    serverFile: fs.existsSync(serverFile) ? serverFile : null,
    agentsDir: path.join(os.homedir(), 'Library', 'LaunchAgents'),
    platform: process.platform,
    uid: process.getuid?.() ?? 0,
    nodes: findNodes,
    hasBrew: () => ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'].some((b) => fs.existsSync(b)),
    launchctl(args, later) {
      if (later) spawn('/bin/sh', ['-c', 'sleep 1; exec /bin/launchctl "$@"', 'sh', ...args], { detached: true, stdio: 'ignore' }).unref();
      else execFileSync('/bin/launchctl', args, { stdio: 'ignore', timeout: 15_000 });
    },
    env: process.env,
    keyAccepted: (key) => dataServerTakesKey(home, key),
    userHome: os.homedir(),
    appHome: appHome(),
    installed: () => installed(appHome()),
    systemctl(args) {
      execFileSync('systemctl', args, { stdio: 'ignore', timeout: 15_000 });
    },
    shortcut(file, target, args) {
      // The paths reach PowerShell through the environment, so no quoting in them can change the script.
      const script = '$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:MERA_NEWS_LNK); $s.TargetPath = $env:MERA_NEWS_LNK_TARGET; $s.Arguments = $env:MERA_NEWS_LNK_ARGS; $s.Save()';
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        env: { ...process.env, MERA_NEWS_LNK: file, MERA_NEWS_LNK_TARGET: target, MERA_NEWS_LNK_ARGS: args },
        stdio: 'ignore',
        timeout: 30_000,
        windowsHide: true,
      });
    },
    startupDir: path.win32.join(process.env.APPDATA || path.win32.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup'),
    // systemd looks under XDG_CONFIG_HOME when it is set, ~/.config otherwise.
    unitDir: path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'systemd', 'user'),
  };
}

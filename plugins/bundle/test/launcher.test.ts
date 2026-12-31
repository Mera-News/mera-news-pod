import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { acquireLock } from 'mera-news-pod/embed';
import { defaultSchemaPath, startFakeDataServer, type FakeDataServer } from 'mera-news-pod/testing';
import type { NewsServerView } from '../../web/src/app-home';
import { setup } from '../src/launcher/setup';
import { assetName, newsServerAsset } from '../src/launcher/update';
import { pack, startReleases, type Releases } from './fixtures/releases';

const pkg = path.resolve(__dirname, '..');
const repo = path.resolve(pkg, '../..');
const dist = path.join(pkg, 'dist');
const VERSION = JSON.parse(fs.readFileSync(path.join(pkg, 'manifest.json'), 'utf8')).version as string;

const newest = (dir: string): number =>
  Math.max(...fs.readdirSync(dir, { withFileTypes: true }).map((e) => (e.isDirectory() ? newest(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).mtimeMs)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function until<T>(what: string, fn: () => Promise<T | undefined | false>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(250);
  }
}

function assertBuilt() {
  assert.ok(fs.existsSync(path.join(dist, 'server.cjs')), 'run npm run build first');
  const sources = Math.max(newest(path.join(pkg, 'src')), newest(path.join(repo, 'plugins/mcp/src')), newest(path.join(repo, 'plugins/web/src')));
  assert.ok(fs.statSync(path.join(dist, 'server.cjs')).mtimeMs >= sources, 'the bundle is older than its sources: run npm run build');
}

/** versions/<v> as the archive unpacks it, with this Node as its Node. */
function unpack(versionDir: string) {
  fs.mkdirSync(path.join(versionDir, 'server'), { recursive: true });
  for (const f of ['server.cjs', 'mcp-plugin.cjs', 'web-plugin.cjs']) fs.copyFileSync(path.join(dist, f), path.join(versionDir, 'server', f));
  fs.cpSync(path.join(dist, 'web'), path.join(versionDir, 'server', 'web'), { recursive: true });
  fs.mkdirSync(path.join(versionDir, 'node', 'bin'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(versionDir, 'node', 'bin', 'node'));
}

const ID = '2cfd05eb763c';
const NEXT_ID = 'aaaaaaaaaaaa';
const need = (id = ID) => ({ id, bytes: 2_400_000, unpackedBytes: 2_500_000, modelBytes: 135_392_016 });
const there = (p: string) => !!fs.lstatSync(p, { throwIfNoEntry: false }); // a dangling link counts

/**
 * A news server folder whose program is the fake store. With `ran`, each start notes which copy it was
 * and its arguments, and files beside `ran` make it start only when the file is gone (.slow), end at once saying the
 * file's text (.crash), take 6 s to stop as with a fetch running (.fetching), or answer prune (.prune).
 */
function program(dir: string, ran?: string) {
  const file = path.join(dir, 'local', 'dist', 'cli.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const note = ran
    ? `import fs from 'node:fs';
const ran = ${JSON.stringify(ran)};
const args = process.argv.slice(2);
if (args[0] !== 'config') fs.appendFileSync(ran + '.args', args.join(' ') + '\\n');
if (args[0] === 'serve') {
  fs.appendFileSync(ran, import.meta.url + '\\n');
  if (fs.existsSync(ran + '.crash')) {
    process.stdout.write(fs.readFileSync(ran + '.crash', 'utf8'));
    process.exit(1);
  }
  while (fs.existsSync(ran + '.slow')) await new Promise((r) => setTimeout(r, 50));
  if (fs.existsSync(ran + '.fetching')) {
    const exit = process.exit;
    process.exit = (code) => setTimeout(() => exit(code), 6000);
  }
}
if (args[0] === 'prune') {
  const port = /--port (\\d+)/.exec(fs.readFileSync(ran + '.args', 'utf8'))[1];
  const serving = await fetch('http://127.0.0.1:' + port + '/health/ready').then(() => true, () => false);
  const reply = fs.existsSync(ran + '.prune') ? fs.readFileSync(ran + '.prune', 'utf8') : JSON.stringify({ ok: true, removed: serving ? 0 : 42 });
  process.stdout.write(reply + '\\n');
  process.exit(reply.includes('"ok":false') ? 2 : 0);
}
`
    : '';
  fs.writeFileSync(file, `${note}await import(${JSON.stringify(pathToFileURL(path.join(__dirname, 'fixtures', 'store-cli.mjs')).href)});\n`);
}

// The launcher is a POSIX shell script here; Windows runs the .cmd, which CI does not cover yet.
describe('the launcher: supervisor, control server and commands', { skip: process.platform === 'win32' }, () => {
  let data: FakeDataServer;
  let root: string;
  let app: string;
  let podHome: string;
  let env: NodeJS.ProcessEnv;
  let storePort: number;
  let opened: string;
  let supervisor: ChildProcess;
  let supervisorOut = '';
  const stray = new Set<number>();

  const launcher = () => path.join(app, 'mera-news');
  const cmd = (...args: string[]) =>
    new Promise<{ code: number; stdout: string; stderr: string }>((resolve) =>
      execFile(launcher(), args, { env, timeout: 90_000 }, (error, stdout, stderr) =>
        resolve({ code: error ? ((error as { code?: number }).code ?? 1) : 0, stdout, stderr }),
      ),
    );
  const status = async () => {
    const r = await cmd('status', '--json');
    assert.equal(r.code, 0, r.stderr);
    return JSON.parse(r.stdout) as { running: boolean; version: string; source: string | null; pod: string | null; store: string | null; ownSources: boolean };
  };
  const runFile = () => JSON.parse(fs.readFileSync(path.join(app, 'run.json'), 'utf8')) as { pid: number; controlPort: number; token: string; storePid: number | null };
  const control = (method: string, route: string, headers: Record<string, string> = {}) => {
    const r = runFile();
    return fetch(`http://127.0.0.1:${r.controlPort}${route}`, { method, headers: { authorization: `Bearer ${r.token}`, ...headers } });
  };
  const setSource = (url: string) => {
    const file = path.join(podHome, 'pod.json');
    const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
    cfg.dataServer.url = url;
    fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
  };

  /** `mera-news mcp`, spoken to as an AI app does. */
  async function withMcp(fn: (call: (name: string, args: object) => Promise<string>, tools: string[]) => Promise<void>) {
    const child = spawn(launcher(), ['mcp'], { env, stdio: 'pipe' }) as ChildProcessWithoutNullStreams;
    let stderr = '';
    child.stderr.on('data', (c) => (stderr += c));
    const lines: string[] = [];
    const waiting: ((l: string) => void)[] = [];
    createInterface({ input: child.stdout }).on('line', (l) => (waiting.length ? waiting.shift()!(l) : lines.push(l)));
    let id = 0;
    const request = async (method: string, params: object = {}) => {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })}\n`);
      const line = await new Promise<string>((resolve, reject) => {
        if (lines.length) return resolve(lines.shift()!);
        const t = setTimeout(() => reject(new Error(`no answer\n${stderr}`)), 45_000);
        waiting.push((l) => (clearTimeout(t), resolve(l)));
      });
      return JSON.parse(line); // every stdout line must be an MCP message
    };
    const exited = new Promise<number | null>((r) => child.once('exit', (code) => r(code)));
    try {
      const init = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
      assert.ok(init.result, `initialize: ${JSON.stringify(init)}\n${stderr}`);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      const tools = ((await request('tools/list')).result?.tools ?? []).map((t: { name: string }) => t.name);
      await fn(async (name, args) => JSON.stringify((await request('tools/call', { name, arguments: args })).result), tools);
    } finally {
      child.stdin.end();
    }
    assert.equal(await exited, 0, stderr);
  }

  before(async () => {
    assertBuilt();

    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mera-launcher-')));
    const home = path.join(root, 'home');
    app = path.join(root, 'app');
    podHome = path.join(root, 'pod');
    const versionDir = path.join(app, 'versions', VERSION);
    fs.mkdirSync(home, { recursive: true });
    unpack(versionDir);
    fs.writeFileSync(path.join(versionDir, 'news-server.json'), JSON.stringify(need()));
    program(path.join(app, 'news-server', ID));
    await setup({ appHome: app, versionDir, platform: process.platform, home, icon: false });
    storePort = JSON.parse(fs.readFileSync(path.join(app, 'launcher.json'), 'utf8')).storePort;

    const schema = path.resolve(defaultSchemaPath());
    data = await startFakeDataServer({ schemaPath: schema, articles: [{ _id: 'a1', title: 'Tram line approved' }], topics: { 'utrecht trams': ['a1'] } });
    fs.mkdirSync(podHome, { mode: 0o700 });
    fs.writeFileSync(path.join(podHome, 'pod.json'), JSON.stringify({ dataServer: { url: data.origin }, reading: { everyMinutes: 15 }, plugins: [] }), { mode: 0o600 });
    fs.writeFileSync(path.join(podHome, 'secrets.json'), '{}\n', { mode: 0o600 });

    opened = path.join(root, 'opened.txt');
    const opener = path.join(root, 'open.sh');
    fs.writeFileSync(opener, `#!/bin/sh\nprintf '%s' "$1" > '${opened}'\n`, { mode: 0o755 });
    env = {
      ...process.env,
      HOME: home,
      MERA_NEWS_APP_HOME: app,
      MERA_POD_HOME: podHome,
      MERA_DATA_SERVER_SCHEMA: schema,
      MERA_NEWS_OPEN_CMD: opener,
      // Nothing leaves the machine: the update check one minute in finds nothing here.
      MERA_NEWS_RELEASES_URL: 'http://127.0.0.1:9',
    };
    for (const k of ['NODE_OPTIONS', 'XDG_CONFIG_HOME', 'MERA_NEWS_DATA_SERVER_URL', 'MERA_POD_DATA_API_KEY']) delete env[k];
  });

  after(async () => {
    if (supervisor && supervisor.exitCode === null) supervisor.kill('SIGKILL');
    for (const pid of stray) if (alive(pid)) process.kill(pid, 'SIGKILL');
    await data?.close();
  });

  it('run starts the pod, and status reaches ready', { timeout: 90_000 }, async () => {
    supervisor = spawn(launcher(), ['run'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    supervisor.stdout!.on('data', (c) => (supervisorOut += c));
    supervisor.stderr!.on('data', (c) => (supervisorOut += c));
    const s = await until('the pod', async () => {
      const s = await status();
      return s.pod === 'ready' && s;
    });
    assert.equal(s.running, true);
    assert.equal(s.version, VERSION);
    assert.equal(s.store, 'off');
    assert.equal(s.ownSources, true);
    assert.equal(fs.statSync(path.join(app, 'run.json')).mode & 0o777, 0o600);
    const cfg = JSON.parse(fs.readFileSync(path.join(podHome, 'pod.json'), 'utf8'));
    assert.equal(cfg.dataServer.url, data.origin, 'the launcher never moves the news source');
    assert.ok(cfg.plugins.some((p: { package: string }) => p.package.endsWith('web-plugin.cjs')), 'the website is part of Mera News');
    assert.match((await cmd('status')).stdout, new RegExp(`^Mera News ${VERSION.replace(/\./g, '\\.')} is running\\.`));
  });

  it('a second run exits 0', async () => {
    const r = await cmd('run');
    assert.equal(r.code, 0);
    assert.match(r.stderr, /Mera News is already running\./);
  });

  it('open hands the browser a signed-in link', { timeout: 30_000 }, async () => {
    const r = await cmd('open');
    assert.equal(r.code, 0, r.stderr);
    const url = await until('the opener', async () => fs.existsSync(opened) && fs.readFileSync(opened, 'utf8'), 10_000);
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/#c=v1\./);
    assert.ok((await fetch(new URL('/', url))).ok);
  });

  it('mcp serves the tools of the running pod', { timeout: 60_000 }, async () => {
    await withMcp(async (call, tools) => {
      assert.ok(tools.includes('search_news'), tools.join(','));
      assert.match(await call('search_news', { query: 'tram' }), /Tram line approved/);
    });
  });

  it('control refuses a wrong token and any Origin', async () => {
    const r = runFile();
    const wrong = await fetch(`http://127.0.0.1:${r.controlPort}/status`, { headers: { authorization: 'Bearer nope' } });
    assert.equal(wrong.status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${r.controlPort}/status`)).status, 401);
    assert.equal((await control('GET', '/status', { origin: `http://127.0.0.1:${r.controlPort}` })).status, 403);
    assert.equal((await control('GET', '/status', { origin: 'https://example.com' })).status, 403);
    assert.equal((await control('GET', '/status')).status, 200);
    assert.equal((await control('GET', '/nothing')).status, 404);
  });

  it('a store that cannot be set up leaves the pod running, so the source can be changed back', { timeout: 90_000 }, async () => {
    const marker = path.join(app, 'store-config-fails');
    fs.writeFileSync(marker, '');
    try {
      setSource(`http://127.0.0.1:${storePort}`);
      assert.equal((await control('POST', '/restart')).status, 200);
      await until('the pod without its store', async () => {
        const s = await status();
        return s.store === 'failed' && s.pod === 'ready';
      }, 30_000);
    } finally {
      fs.rmSync(marker, { force: true });
    }
    setSource(data.origin);
    assert.equal((await control('POST', '/restart')).status, 200);
    await until('the pod on the first source', async () => {
      const s = await status();
      return s.store === 'off' && s.pod === 'ready';
    }, 30_000);
    assert.equal(fs.existsSync(path.join(app, 'store')), false);
  });

  it('pointing pod.json at the store and restarting starts the store and reads news from it', { timeout: 90_000 }, async () => {
    setSource(`http://127.0.0.1:${storePort}`);
    assert.equal((await control('POST', '/restart')).status, 200);
    const s = await until('the store', async () => {
      const s = await status();
      return s.store === 'ready' && s.pod === 'ready' && s;
    });
    assert.equal(s.source, 'own');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(app, 'store', 'config.json'), 'utf8')), { 'embedder.model': 'e5-small' });
    const { storePid } = runFile();
    assert.ok(storePid && alive(storePid));
    stray.add(storePid);
    await withMcp(async (call) => {
      assert.match(await call('search_news', { query: 'bakery' }), /Bakery opens on the canal/);
    });
  });

  it('pointing it back stops the store', { timeout: 90_000 }, async () => {
    const { storePid } = runFile();
    setSource(data.origin);
    assert.equal((await control('POST', '/restart')).status, 200);
    await until('the store to stop', async () => {
      const s = await status();
      return s.store === 'off' && s.pod === 'ready';
    });
    await until('the store process to exit', async () => !alive(storePid!), 15_000);
    assert.equal(runFile().storePid, null);
    assert.match(fs.readFileSync(path.join(app, 'logs', 'store.log'), 'utf8'), /"event":"serve_stop"/, 'the store stopped on disconnect, not a kill');
  });

  it('stop waits for the exit and frees both locks', { timeout: 90_000 }, async () => {
    const exited = new Promise<number | null>((r) => supervisor.once('exit', (code) => r(code)));
    const r = await cmd('stop');
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, 'Mera News stopped.\n');
    assert.equal(await exited, 0, supervisorOut);
    assert.equal(fs.existsSync(path.join(app, 'run.json')), false);
    acquireLock(path.join(app, 'launcher.lock.db')).release();
    acquireLock(path.join(podHome, 'data', 'pod.lock.db')).release();
    assert.equal((await status()).running, false);
  });

  it('open says another app holds Mera News instead of timing out', { timeout: 60_000 }, async () => {
    const lock = acquireLock(path.join(podHome, 'data', 'pod.lock.db')); // as an AI app's extension does
    try {
      const started = Date.now();
      const r = await cmd('open');
      assert.equal(r.code, 1);
      assert.match(r.stderr, /already open in another app/);
      assert.ok(Date.now() - started < 30_000, 'it does not wait out the minute');
      assert.equal((await status()).pod, 'blocked');
    } finally {
      lock.release();
    }
    assert.equal((await cmd('stop')).code, 0);
  });

  it('uninstall removes the install and keeps the profile', { timeout: 30_000 }, async () => {
    const r = await cmd('uninstall');
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.includes(podHome) && r.stdout.includes(path.join(app, 'store')), r.stdout);
    for (const f of ['versions', 'current', 'mera-news', 'launcher.json', 'run.json']) assert.equal(fs.existsSync(path.join(app, f)), false, f);
    assert.ok(fs.existsSync(path.join(podHome, 'pod.json')));
    assert.ok(fs.existsSync(path.join(app, 'store', 'config.json')));
  });
});

// Both homes as install.sh leaves them when the person chose a folder: links into one "Mera News".
describe('uninstall with the homes in a chosen folder', { skip: process.platform === 'win32' }, () => {
  const roots: string[] = [];
  after(() => roots.forEach((r) => fs.rmSync(r, { recursive: true, force: true })));

  const write = (file: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
  };

  /** A set up install with data in it. `linked` false leaves the old hidden folders in the home folder. */
  async function install(linked: boolean, homeThroughLink = false) {
    assertBuilt();
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mera-uninstall-')));
    roots.push(root);
    let home = path.join(root, 'home');
    fs.mkdirSync(path.join(home, 'Desktop'), { recursive: true });
    if (homeThroughLink) {
      // As on a system where the home folder is reached through a link, such as /home on Fedora Atomic.
      fs.symlinkSync(home, path.join(root, 'linked-home'));
      home = path.join(root, 'linked-home');
    }
    const app = path.join(home, '.mera-news');
    const podHome = path.join(home, '.mera-news-pod');
    const place = path.join(root, 'chosen', 'Mera News');
    if (linked) {
      fs.mkdirSync(path.join(place, 'my-data'), { recursive: true, mode: 0o700 });
      fs.symlinkSync(place, app);
      fs.symlinkSync(path.join(place, 'my-data'), podHome);
    }
    const versionDir = path.join(app, 'versions', VERSION);
    unpack(versionDir);
    fs.mkdirSync(podHome, { recursive: true, mode: 0o700 });
    await setup({ appHome: app, versionDir: fs.realpathSync(versionDir), platform: process.platform, home, icon: true, desktopIcon: true });
    write(path.join(podHome, 'pod.json'));
    fs.mkdirSync(path.join(podHome, 'data'));
    acquireLock(path.join(podHome, 'data', 'pod.lock.db')).release();
    write(path.join(app, 'store', 'config.json'));
    write(path.join(app, 'logs', 'launcher.log'));
    acquireLock(path.join(app, 'launcher.lock.db')).release();
    write(path.join(app, 'launcher.lock.db-journal'));
    write(path.join(app, '.DS_Store'));
    write(path.join(podHome, '.DS_Store'));

    // The installed launcher names no home in its environment: both come from HOME.
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: home };
    for (const k of ['NODE_OPTIONS', 'XDG_CONFIG_HOME', 'MERA_NEWS_APP_HOME', 'MERA_POD_HOME', 'MERA_NEWS_DATA_SERVER_URL', 'MERA_POD_DATA_API_KEY']) delete env[k];
    const run = (...args: string[]) =>
      new Promise<{ code: number; stdout: string; stderr: string }>((resolve) =>
        execFile(path.join(app, 'mera-news'), args, { env, timeout: 30_000 }, (error, stdout, stderr) =>
          resolve({ code: error ? ((error as { code?: number }).code ?? 1) : 0, stdout, stderr }),
        ),
      );
    return { home, app, podHome, place, run, uninstall: (...args: string[]) => run('uninstall', ...args) };
  }
  const REMOVED = 'Mera News is removed, with its profile, settings and sources.\n';

  it('setup without a terminal prints the MCP server an agent adds to itself, and marks the first run', { timeout: 60_000 }, async () => {
    const { app, podHome, run } = await install(true);
    fs.rmSync(path.join(podHome, 'pod.json')); // a new install
    const r = await run('setup', '--no-open', '--no-icon');
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.endsWith(`add this MCP server to it: ${path.join(app, 'mera-news')} mcp\n`), r.stdout);
    const web = path.join(podHome, 'data', 'plugins', 'web');
    assert.ok(fs.existsSync(path.join(web, 'agent-picks')));
    // The first page is saved before an agent can save a fact, and an update never goes back to it.
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(web, 'first-run.json'), 'utf8')), { step: 'welcome' });
    fs.writeFileSync(path.join(podHome, 'pod.json'), '{}');
    fs.rmSync(path.join(web, 'first-run.json'));
    fs.rmSync(path.join(web, 'agent-picks'));
    assert.equal((await run('setup', '--no-open', '--no-icon', '--terminal')).code, 0);
    assert.deepEqual([fs.existsSync(path.join(web, 'first-run.json')), fs.existsSync(path.join(web, 'agent-picks'))], [false, false]);
  });

  it('uninstall keeps the data and both links, and names the folder and both links', { timeout: 60_000 }, async () => {
    const { home, app, podHome, place, uninstall } = await install(true);
    const r = await uninstall();
    assert.equal(r.code, 0, r.stderr);
    assert.equal(
      r.stdout,
      `Mera News is removed. Your profile and settings are kept in ${path.join(place, 'my-data')}, and your news server's sources and news in ${path.join(place, 'store')}. To remove them too, delete ${place} and the links ${app} and ${podHome}.\n`,
    );
    for (const f of ['versions', 'current', 'mera-news', 'launcher.json']) assert.equal(there(path.join(place, f)), false, f);
    assert.equal(fs.readlinkSync(app), place);
    assert.equal(fs.readlinkSync(podHome), path.join(place, 'my-data'));
    assert.ok(fs.existsSync(path.join(podHome, 'pod.json')));
    assert.ok(fs.existsSync(path.join(app, 'store', 'config.json')));
    assert.deepEqual(fs.readdirSync(path.join(home, 'Desktop')), []);
  });

  it('uninstall --delete-data removes the data, the links and the Mera News folder', { timeout: 60_000 }, async () => {
    const { home, app, podHome, place, uninstall } = await install(true);
    const r = await uninstall('--delete-data');
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, REMOVED);
    assert.deepEqual([place, app, podHome].filter(there), []);
    assert.ok(there(path.dirname(place)), 'the chosen folder itself stays');
    assert.deepEqual(fs.readdirSync(path.join(home, 'Desktop')), []);
  });

  it("a file of the person's own in Mera News stays with the folder, and the links go", { timeout: 60_000 }, async () => {
    const { app, podHome, place, uninstall } = await install(true);
    fs.writeFileSync(path.join(place, 'notes.txt'), 'mine');
    const r = await uninstall('--delete-data');
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(fs.readdirSync(place), ['notes.txt']);
    assert.equal(fs.readFileSync(path.join(place, 'notes.txt'), 'utf8'), 'mine');
    assert.deepEqual([app, podHome].filter(there), []);
  });

  it('--delete-data with the data folder already deleted says only that Mera News is removed', { timeout: 60_000 }, async () => {
    const { app, podHome, place, uninstall } = await install(true);
    fs.rmSync(path.join(place, 'my-data'), { recursive: true });
    const r = await uninstall('--delete-data');
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, REMOVED);
    assert.deepEqual([place, app, podHome].filter(there), []);
  });

  it('--delete-data names an older data folder it leaves in Mera News', { timeout: 60_000 }, async () => {
    const { podHome, place, uninstall } = await install(true);
    fs.rmSync(podHome);
    fs.mkdirSync(podHome);
    const r = await uninstall('--delete-data');
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.includes(`This data folder is still there: ${path.join(place, 'my-data')}.`), r.stdout);
    assert.ok(there(path.join(place, 'my-data')) && !there(podHome));
  });

  it('uninstall removes the news server and keeps the news', { timeout: 60_000 }, async () => {
    const { place, app, uninstall } = await install(true);
    write(path.join(app, 'news-server', ID, 'VERSION'));
    for (const d of ['news-server.removing', 'store.removing']) write(path.join(app, d, 'x'));
    assert.equal((await uninstall()).code, 0);
    assert.deepEqual(['news-server', 'news-server.removing', 'store.removing'].filter((f) => there(path.join(place, f))), []);
    assert.ok(there(path.join(place, 'store', 'config.json')));
  });

  it('uninstall --delete-data removes both', { timeout: 60_000 }, async () => {
    const { place, app, uninstall } = await install(true);
    write(path.join(app, 'news-server', ID, 'VERSION'));
    write(path.join(app, 'store.removing', 'x'));
    const r = await uninstall('--delete-data');
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, REMOVED);
    assert.equal(there(place), false);
  });

  it('--delete-data keeps a folder the person linked the data folder to, removes the link and says so', { timeout: 60_000 }, async () => {
    const { home, app, podHome, uninstall } = await install(false);
    const mine = path.join(path.dirname(home), 'mine');
    fs.renameSync(podHome, mine);
    fs.symlinkSync(mine, podHome);
    write(path.join(mine, 'notes.txt'));
    const before = fs.readdirSync(mine, { recursive: true }).sort();
    const r = await uninstall('--delete-data');
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, `Mera News is removed. This data folder is still there: ${mine}. Delete it if you do not need it.\n`);
    assert.deepEqual(fs.readdirSync(mine, { recursive: true }).sort(), before);
    assert.equal(fs.readFileSync(path.join(mine, 'pod.json'), 'utf8'), 'x');
    assert.deepEqual([app, podHome].filter(there), []);
  });

  it('with no links, --delete-data leaves no app folder behind', { timeout: 60_000 }, async () => {
    const { app, podHome, uninstall } = await install(false);
    const r = await uninstall('--delete-data');
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, REMOVED);
    assert.deepEqual([app, podHome].filter(there), []);
  });

  it('with no links and a home folder reached through a link, --delete-data still ends well', { timeout: 60_000 }, async () => {
    const { app, podHome, uninstall } = await install(false, true);
    const r = await uninstall('--delete-data');
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, REMOVED);
    assert.deepEqual([app, podHome].filter(there), []);
  });
});

describe('the launcher and the news server', { skip: process.platform === 'win32' }, () => {
  let data: FakeDataServer;
  const cleanups: (() => Promise<unknown>)[] = [];

  before(async () => {
    assertBuilt();
    data = await startFakeDataServer({ schemaPath: path.resolve(defaultSchemaPath()), articles: [{ _id: 'a1', title: 'Tram line approved' }], topics: {} });
  });
  after(async () => {
    for (const c of cleanups.reverse()) await c();
    await data?.close();
  });

  /** A news server asset as the release carries it: 2.4 MB, so the sizes can be read in megabytes. */
  function asset(id: string, ran: string): Buffer {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mera-asset-'));
    program(dir, ran);
    fs.writeFileSync(path.join(dir, 'local', 'weights'), randomBytes(2_400_000));
    fs.writeFileSync(path.join(dir, 'VERSION'), `${id}\n`);
    const body = pack(dir);
    fs.rmSync(dir, { recursive: true });
    return body;
  }

  /** An install on its own loopback releases: `own` takes news from the news server, `program` puts one there. */
  async function world(o: { own?: boolean; program?: boolean; env?: NodeJS.ProcessEnv } = {}) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mera-news-server-')));
    const home = path.join(root, 'home');
    const app = path.join(root, 'app');
    const podHome = path.join(root, 'pod');
    const ran = path.join(root, 'ran');
    const versionDir = path.join(app, 'versions', VERSION);
    fs.mkdirSync(home, { recursive: true });
    unpack(versionDir);
    fs.writeFileSync(path.join(versionDir, 'news-server.json'), JSON.stringify(need()));
    if (o.program) program(path.join(app, 'news-server', ID), ran);
    await setup({ appHome: app, versionDir, platform: process.platform, home, icon: false });
    const { storePort } = JSON.parse(fs.readFileSync(path.join(app, 'launcher.json'), 'utf8'));
    fs.mkdirSync(podHome, { mode: 0o700 });
    const url = o.own ? `http://127.0.0.1:${storePort}` : data.origin;
    fs.writeFileSync(path.join(podHome, 'pod.json'), JSON.stringify({ dataServer: { url }, reading: { everyMinutes: 15 }, plugins: [] }), { mode: 0o600 });
    fs.writeFileSync(path.join(podHome, 'secrets.json'), '{}\n', { mode: 0o600 });

    const releases: Releases = await startReleases();
    releases.latest = VERSION;
    releases.add(VERSION, newsServerAsset(ID, process.platform), asset(ID, ran));

    const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, MERA_NEWS_APP_HOME: app, MERA_POD_HOME: podHome, MERA_DATA_SERVER_SCHEMA: path.resolve(defaultSchemaPath()), MERA_NEWS_RELEASES_URL: releases.base, ...o.env };
    for (const k of ['NODE_OPTIONS', 'XDG_CONFIG_HOME', 'MERA_NEWS_DATA_SERVER_URL', 'MERA_POD_DATA_API_KEY']) delete env[k];
    const cmd = (...args: string[]) =>
      new Promise<{ code: number; stdout: string; stderr: string }>((resolve) =>
        execFile(path.join(app, 'mera-news'), args, { env, timeout: 60_000 }, (error, stdout, stderr) =>
          resolve({ code: error ? ((error as { code?: number }).code ?? 1) : 0, stdout, stderr }),
        ),
      );
    const run = () => JSON.parse(fs.readFileSync(path.join(app, 'run.json'), 'utf8')) as { pid: number; controlPort: number; token: string; storePid: number | null };
    const control = async (method: string, route: string) => {
      const r = run();
      const res = await fetch(`http://127.0.0.1:${r.controlPort}${route}`, { method, headers: { authorization: `Bearer ${r.token}` } });
      return { status: res.status, body: (await res.json()) as NewsServerView & { code?: string; store?: string; pod?: string } };
    };
    const view = async () => (await control('GET', '/news-server')).body;
    let supervisor: ChildProcess | undefined;
    let output = '';
    const start = async () => {
      supervisor = spawn(path.join(app, 'mera-news'), ['run'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      supervisor.stdout!.on('data', (c) => (output += c));
      supervisor.stderr!.on('data', (c) => (output += c));
      await until('the pod', async () => fs.existsSync(path.join(app, 'run.json')) && (await control('GET', '/status').catch(() => undefined))?.body.pod === 'ready');
    };
    const stop = async () => {
      if (!supervisor || supervisor.exitCode !== null) return;
      const exited = new Promise((r) => supervisor!.once('exit', r));
      await cmd('stop');
      await exited;
    };
    cleanups.push(async () => {
      await stop();
      await releases.close();
      fs.rmSync(root, { recursive: true, force: true });
    });
    return {
      root,
      app,
      podHome,
      ran,
      env,
      releases,
      cmd,
      control,
      view,
      start,
      stop,
      /** The knob files and the argument lines of `program`. */
      knob: (name: string, text = '') => fs.writeFileSync(`${ran}.${name}`, text),
      drop: (name: string) => fs.rmSync(`${ran}.${name}`, { force: true }),
      argLines: (command: string) => (fs.existsSync(`${ran}.args`) ? fs.readFileSync(`${ran}.args`, 'utf8').split('\n').filter((l) => l.startsWith(`${command} `)) : []),
      /** The view once nothing asked of the news server is left to do and it answers. */
      settled: () => until('the news server to be done', async () => {
        const s = await view();
        return s.doing === null && s.running === 'ready' && s;
      }),
      /** null while no launcher has written run.json: between an update and the next start. */
      storePid: () => (there(path.join(app, 'run.json')) ? run().storePid : null),
      output: () => output,
      current: () => path.basename(fs.realpathSync(path.join(app, 'current'))),
      /** The news server folders, and the last one that was started. */
      programs: () => (there(path.join(app, 'news-server')) ? fs.readdirSync(path.join(app, 'news-server')).sort() : []),
      lastRan: () => (fs.existsSync(ran) ? fs.readFileSync(ran, 'utf8').trim().split('\n').at(-1)! : ''),
      storeState: async () => (await control('GET', '/status')).body.store,
      /** A newer release, offered: it needs news server `id`, and `server` replaces its program. */
      offer(v: string, id: string, server?: string) {
        const dir = path.join(root, `release-${v}`);
        unpack(dir);
        fs.writeFileSync(path.join(dir, 'news-server.json'), JSON.stringify(need(id)));
        fs.writeFileSync(path.join(dir, 'VERSION'), `${v}\n`);
        if (server) fs.writeFileSync(path.join(dir, 'server', 'server.cjs'), server);
        releases.add(v, assetName(v, process.platform), pack(dir));
        releases.add(v, newsServerAsset(id, process.platform), asset(id, ran));
        releases.latest = v;
        fs.writeFileSync(path.join(app, 'update.json'), JSON.stringify({ current: VERSION, latest: v, failed: null, checkedAt: new Date().toISOString() }));
      },
    };
  }

  const NAME = newsServerAsset(ID, process.platform);
  const NEXT = newsServerAsset(NEXT_ID, process.platform);

  it('`mera-news update` asks GitHub before it answers, and a start names the version that runs', { timeout: 90_000 }, async () => {
    const w = await world({});
    const file = path.join(w.app, 'update.json');
    // As the version before leaves it: itself as current, this one on offer.
    fs.writeFileSync(file, JSON.stringify({ current: '0.0.1', latest: VERSION, failed: null, checkedAt: new Date().toISOString() }));
    await w.start();
    const { update } = (await w.control('GET', '/status')).body as unknown as { update: { current: string; latest: string | null } };
    assert.deepEqual([update.current, update.latest], [VERSION, null]);

    // Within the first minute no check has run: nothing but the question itself can know of a release.
    assert.match((await w.cmd('update')).stdout, /^Mera News is up to date\.\n$/);
    w.offer('99.0.0', ID);
    fs.rmSync(file);
    assert.match((await w.cmd('update')).stdout, /^Mera News is updating to 99\.0\.0\./);
    await until('the new version', async () => w.current() === '99.0.0' && !there(path.join(w.app, 'pending-update')));
  });

  it('`mera-news update` never says up to date when it could not ask', { timeout: 90_000 }, async () => {
    const w = await world({});
    await w.start();
    await w.releases.close();
    const said = (await w.cmd('update')).stdout;
    assert.doesNotMatch(said, /up to date/);
    assert.match(said, /GitHub could not be reached\./);
  });

  it('control downloads, reports, cancels and removes the news server', { timeout: 90_000 }, async () => {
    const w = await world();
    await w.start();
    const first = await w.view();
    assert.deepEqual(
      [first.state, first.inUse, first.running, first.bytes, first.error, first.program, first.data],
      ['not_downloaded', false, 'off', 2_400_000, null, path.join(w.app, 'news-server'), path.join(w.app, 'store')],
    );
    assert.deepEqual(w.releases.asked, [], 'nothing is fetched before the click');

    w.releases.fault(NAME, 'slow');
    assert.equal((await w.control('POST', '/news-server/download')).body.state, 'downloading');
    await until('bytes', async () => (await w.view()).doneBytes > 0);
    assert.equal((await w.control('POST', '/news-server/download')).body.state, 'downloading');
    const busy = await w.control('POST', '/news-server/remove?deleteData=0');
    assert.deepEqual([busy.status, busy.body.code], [409, 'news_server_downloading']);
    assert.equal((await w.control('POST', '/news-server/cancel')).body.state, 'not_downloaded');
    // Clicked again at once: the new try waits for the cancelled one to clean up.
    w.releases.fault(NAME, 'sum');
    await w.control('POST', '/news-server/download');
    const bad = await until('the refusal', async () => {
      const s = await w.view();
      return s.error ? s : undefined;
    });
    assert.deepEqual([bad.state, bad.error!.code], ['not_downloaded', 'news_server_checksum']);
    assert.match((await w.cmd('status')).stdout, /The news server is not downloaded\.\nThe download does not match its checksum, so it was not installed\. Try again\./);
    assert.equal((await w.control('POST', '/news-server/cancel')).body.error, null);
    assert.deepEqual(w.programs(), []);

    w.releases.fault(NAME, null);
    await w.control('POST', '/news-server/download');
    await until('the news server', async () => (await w.view()).state === 'downloaded');
    assert.deepEqual(w.programs(), [ID]);
    assert.equal(w.storePid(), null, 'downloading it does not start it');

    fs.mkdirSync(path.join(w.app, 'store'));
    fs.writeFileSync(path.join(w.app, 'store', 'news.db'), 'news');
    assert.equal((await w.view()).dataBytes, 4);
    const removed = await w.control('POST', '/news-server/remove?deleteData=1');
    assert.deepEqual([removed.status, removed.body.state, removed.body.dataBytes], [200, 'not_downloaded', 0]);
    await until('the folders to go', async () => !['news-server', 'news-server.removing', 'store', 'store.removing'].some((f) => there(path.join(w.app, f))));

    fs.rmSync(path.join(w.app, 'versions', VERSION, 'news-server.json'));
    const none = await w.control('POST', '/news-server/download');
    assert.deepEqual([none.status, none.body.code], [409, 'news_server_unsupported']);
  });

  it('remove is refused while news comes from it', { timeout: 90_000 }, async () => {
    const w = await world({ own: true, program: true });
    await w.start();
    await until('the news server', async () => (await w.storeState()) === 'ready');
    const r = await w.control('POST', '/news-server/remove?deleteData=1');
    assert.deepEqual([r.status, r.body.code], [409, 'news_server_in_use']);
    assert.deepEqual(w.programs(), [ID]);
    const s = await w.view();
    assert.deepEqual([s.state, s.inUse, s.running], ['downloaded', true, 'ready']);
  });

  it('after an update from 0.4.25 the old store runs in place, then is copied', { timeout: 90_000 }, async () => {
    const w = await world({ own: true });
    const old = path.join(w.app, 'versions', '0.4.25');
    program(path.join(old, 'store'), w.ran);
    fs.writeFileSync(path.join(w.app, 'previous'), '0.4.25\n');
    fs.writeFileSync(path.join(w.app, 'pending-update'), `${VERSION}\n`);
    await w.start();
    await until('the old store', async () => (await w.storeState()) === 'ready');
    assert.match(w.lastRan(), /\/versions\/0\.4\.25\/store\//);
    await until('the copy', async () => there(path.join(w.app, 'news-server', ID, 'VERSION')));
    assert.equal((await w.view()).state, 'downloaded');
    assert.deepEqual(w.releases.asked, []);
    assert.ok(there(path.join(old, 'store')));
    await w.stop();
    await w.start();
    await until('the copy to run', async () => (await w.storeState()) === 'ready');
    assert.match(w.lastRan(), /\/news-server\/2cfd05eb763c\//);
  });

  it('after an update from 0.4.25 to another news server the old one runs until the new one is here', { timeout: 120_000 }, async () => {
    const w = await world({ own: true });
    const old = path.join(w.app, 'versions', '0.4.25');
    program(path.join(old, 'store'), w.ran);
    fs.writeFileSync(path.join(w.app, 'versions', VERSION, 'news-server.json'), JSON.stringify(need(NEXT_ID)));
    fs.writeFileSync(path.join(w.app, 'previous'), '0.4.25\n');
    fs.writeFileSync(path.join(w.app, 'pending-update'), `${VERSION}\n`);
    w.releases.add(VERSION, NEXT, asset(NEXT_ID, w.ran));
    w.releases.fault(NEXT, 'sum');
    await w.start();
    const failed = await until('the failed download', async () => {
      const s = await w.view();
      return !!s.error && s;
    });
    assert.deepEqual([failed.state, failed.running, failed.error!.code], ['not_downloaded', 'ready', 'news_server_checksum']);
    assert.match(w.lastRan(), /\/versions\/0\.4\.25\/store\//);
    assert.match(
      (await w.cmd('status')).stdout,
      /News comes from your news server\. An older version of it runs until the new one is downloaded\.\nThe download does not match its checksum, so it was not installed\./,
    );
    // A later version waits for its own news server, or its first start would delete the one that runs.
    w.offer('99.0.0', NEXT_ID);
    w.releases.fault(NEXT, 'sum');
    await w.control('POST', '/update');
    await until('the update to end', async () => (await w.control('POST', '/news-server/restart')).status === 200);
    assert.equal(w.current(), VERSION);
    await w.settled();

    w.releases.fault(NEXT, null);
    await w.control('POST', '/news-server/download');
    await until('the new news server', async () => /\/news-server\/aaaaaaaaaaaa\//.test(w.lastRan()) && (await w.storeState()) === 'ready');
    assert.equal((await w.view()).state, 'downloaded');
    await until('the pod to start again', async () => fs.readFileSync(path.join(w.app, 'logs', 'pod.log'), 'utf8').split('Mera News is running on its own.').length > 2);
  });

  it('an install that uses its own sources and has no program gets it by itself and keeps its news', { timeout: 90_000 }, async () => {
    const w = await world({ own: true });
    fs.mkdirSync(path.join(w.app, 'store'));
    fs.writeFileSync(path.join(w.app, 'store', 'news.db'), 'news');
    w.releases.fault(NAME, 'slow');
    await w.start();
    const s = await until('the download', async () => {
      const s = await w.view();
      return s.doneBytes > 0 && s;
    });
    assert.deepEqual([s.state, s.inUse, s.running], ['downloading', true, 'waiting']);
    assert.match(
      (await w.cmd('status')).stdout,
      /News comes from your news server\. It is missing from this computer, so there is no new news yet\. Its sources and news are kept\.\nThe news server is downloading: 1 of 2 MB\./,
    );
    w.releases.fault(NAME, null);
    await until('the news server and the pod', async () => (await w.storeState()) === 'ready' && (await w.control('GET', '/status')).body.pod === 'ready');
    assert.equal(fs.readFileSync(path.join(w.app, 'store', 'news.db'), 'utf8'), 'news');
    await until('the pod to start again', async () => fs.readFileSync(path.join(w.app, 'logs', 'pod.log'), 'utf8').split('Mera News is running on its own.').length > 2);
  });

  it('a failed news server download leaves the old version and its server running', { timeout: 120_000 }, async () => {
    const w = await world({ own: true, program: true });
    await w.start();
    await until('the news server', async () => (await w.storeState()) === 'ready');
    await w.control('POST', '/news-server/settings?everyMinutes=120');
    await w.settled();
    const pid = w.storePid();
    w.offer('99.0.0', NEXT_ID);
    w.releases.fault(NEXT, 'slow');
    await w.control('POST', '/update');
    const fetching = await until('the fetch', async () => {
      const s = await w.view();
      return (s.update?.doneBytes ?? 0) > 0 && s;
    });
    assert.deepEqual([fetching.state, fetching.update!.version, fetching.update!.bytes], ['downloaded', '99.0.0', 2_400_000]);
    for (const route of ['download', 'settings?everyMinutes=60', 'restart', 'delete-old?days=7']) {
      const refused = await w.control('POST', `/news-server/${route}`);
      assert.deepEqual([refused.status, refused.body.code], [409, 'news_server_updating'], route);
    }
    assert.match((await w.cmd('status')).stdout, /\nMera News 99\.0\.0 is being installed\. Its news server is downloading: 1 of 2 MB\.\n$/);

    // Asked twice, it runs once: a cancel ends it.
    assert.deepEqual((await w.control('POST', '/update')).body as unknown, { updating: true, version: '99.0.0' });
    await w.control('POST', '/news-server/cancel');
    // Free again: the download is only refused while an update runs, and here there is nothing to download.
    const free = () => until('the update to end', async () => (await w.control('POST', '/news-server/download')).status === 200);
    await free();
    await sleep(1_000);
    assert.equal(w.releases.asked.filter((a) => a === assetName('99.0.0', process.platform)).length, 1);
    // The check behind each ask records the news server the release brings, and nothing of it is downloading.
    assert.equal((await w.view()).update?.doneBytes ?? null, null);

    w.releases.fault(NEXT, 'refused');
    await w.control('POST', '/update');
    await free();
    assert.equal((await w.view()).error?.code, 'news_server_release');
    assert.equal(w.current(), VERSION);
    assert.equal(w.storePid(), pid);
    assert.ok(alive(pid!));
    assert.deepEqual(w.programs(), [ID]);

    w.releases.fault(NEXT, null);
    await w.control('POST', '/update');
    await until('the new version', async () => w.current() === '99.0.0' && !there(path.join(w.app, 'pending-update')) && (await w.storeState().catch(() => '')) === 'ready');
    assert.match(w.lastRan(), /\/news-server\/aaaaaaaaaaaa\//);
    assert.deepEqual(w.programs(), [ID, NEXT_ID].sort(), 'the version before keeps its own');
    assert.match(w.argLines('serve').at(-1)!, /--every 120$/, 'the setting survives the update');
  });

  it('an update says that it downloads and how far it is, or why it failed, and can be asked again', { timeout: 90_000 }, async () => {
    const w = await world({});
    await w.start();
    w.offer('99.0.0', ID);
    const archive = assetName('99.0.0', process.platform);
    const state = async () => (await w.control('GET', '/update')).body as unknown as { updating: { version: string; doneBytes: number; bytes: number | null } | null; error: string | null };
    assert.deepEqual(await state(), { updating: null, error: null });

    w.releases.fault(archive, 'cut');
    await w.control('POST', '/update');
    const failed = await until('the failure', async () => {
      const s = await state();
      return s.error !== null && s;
    });
    assert.deepEqual(failed, { updating: null, error: 'The download stopped before it finished. Check your internet connection.' });
    assert.equal(w.current(), VERSION);
    assert.match((await w.cmd('status')).stdout, /\nMera News 99\.0\.0 is ready to install\. The last try failed: The download stopped before it finished\. Check your internet connection\. Run: mera-news update\n$/);

    w.releases.fault(archive, 'slow');
    await w.control('POST', '/update');
    const running = await until('the download', async () => {
      const s = await state();
      return (s.updating?.doneBytes ?? 0) > 0 && s;
    });
    assert.equal(running.error, null);
    assert.equal(running.updating!.version, '99.0.0');
    assert.ok(running.updating!.bytes! > running.updating!.doneBytes);

    w.releases.fault(archive, null);
    await until('the new version', async () => w.current() === '99.0.0' && !there(path.join(w.app, 'pending-update')));
  });

  it('a news server that stops while an update downloads is started again', { timeout: 90_000 }, async () => {
    const w = await world({ own: true, program: true });
    await w.start();
    await until('the news server', async () => (await w.storeState()) === 'ready');
    w.offer('99.0.0', NEXT_ID);
    w.releases.fault(NEXT, 'slow');
    await w.control('POST', '/update');
    await until('the fetch', async () => ((await w.view()).update?.doneBytes ?? 0) > 0);
    process.kill(w.storePid()!, 'SIGKILL');
    await until('it to be missed', async () => (await w.storeState()) === 'failed');
    await until('it to run again', async () => (await w.storeState()) === 'ready', 20_000);
    assert.ok(((await w.view()).update?.doneBytes ?? 0) > 0, 'the update still downloads');
  });

  it('a download Mera News started itself is tried again by itself, until Cancel', { timeout: 90_000 }, async () => {
    const w = await world({ own: true, env: { MERA_NEWS_RETRY_MS: '300' } });
    const asked = () => w.releases.asked.length;
    w.releases.fault(NAME, 'cut');
    await w.start();
    await until('a second try', async () => asked() >= 2);
    await w.control('POST', '/news-server/cancel');
    await sleep(500);
    const then = asked();
    await sleep(1_500);
    assert.equal(asked(), then, 'Cancel ends the tries');
    await w.control('POST', '/news-server/download');
    await until('a second try after a click', async () => asked() >= then + 2);
    w.releases.fault(NAME, null);
    await until('the news server', async () => (await w.storeState()) === 'ready');
    assert.equal((await w.view()).error, null);
  });

  it('the install command waits for a download the launcher already runs', { timeout: 90_000 }, async () => {
    const w = await world({ own: true });
    w.releases.fault(NAME, 'slow');
    await w.start();
    await until('the download', async () => (await w.view()).doneBytes > 0);
    const next = path.join(w.app, 'versions', '99.0.0');
    unpack(next);
    fs.writeFileSync(path.join(next, 'news-server.json'), JSON.stringify(need()));
    const installed = new Promise<{ error: Error | null; stdout: string; stderr: string }>((resolve) =>
      execFile(process.execPath, [path.join(next, 'server', 'server.cjs'), 'setup', '--no-open', '--no-icon', '--terminal'], { env: w.env }, (error, stdout, stderr) => resolve({ error, stdout, stderr })),
    );
    await sleep(1_500);
    w.releases.fault(NAME, null);
    const r = await installed;
    assert.equal(r.error, null, r.stderr);
    assert.deepEqual(w.releases.asked, [NAME], 'fetched once');
    assert.deepEqual(w.programs(), [ID]);
    assert.equal(w.current(), '99.0.0');
  });

  it('an update with the same news server downloads none', { timeout: 120_000 }, async () => {
    for (const [has, id] of [[true, ID], [false, NEXT_ID]] as const) {
      const w = await world({ program: has });
      await w.start();
      w.offer('99.0.0', id);
      await w.control('POST', '/update');
      await until('the new version', async () => w.current() === '99.0.0' && !there(path.join(w.app, 'pending-update')));
      assert.deepEqual(w.releases.asked, [assetName('99.0.0', process.platform)], has ? 'the same news server' : 'no news server on this computer');
      await w.stop();
    }
  });

  it('a rollback runs the server of the version it returns to', { timeout: 120_000 }, async () => {
    const w = await world({ own: true, program: true });
    await w.start();
    await until('the news server', async () => (await w.storeState()) === 'ready');
    await w.control('POST', '/news-server/settings?everyMinutes=180');
    await w.settled();
    w.offer('99.0.0', NEXT_ID, 'process.exit(3);\n');
    const before = w.storePid();
    await w.control('POST', '/update');
    await until('the version before', async () => there(path.join(w.app, 'versions', '99.0.0')) && w.current() === VERSION && !there(path.join(w.app, 'pending-update')) && w.storePid() !== before && (await w.storeState().catch(() => '')) === 'ready');
    assert.ok(w.releases.asked.includes(NEXT), 'the new one was fetched before the switch');
    assert.match(w.lastRan(), /\/news-server\/2cfd05eb763c\//);
    assert.match(w.argLines('serve').at(-1)!, /--every 180$/, 'the setting survives the rollback');
  });

  it('the news server is started with the interval that is set, and none when only asked', { timeout: 90_000 }, async () => {
    const w = await world({ own: true, program: true });
    await w.start();
    const first = await w.settled();
    assert.equal(first.everyMinutes, 30);
    assert.match(first.startedAt!, /^\d{4}-\d\d-\d\dT/);
    assert.match(w.argLines('serve').at(-1)!, /--every 30$/, 'a missing setting is 30');

    const asked = await w.control('POST', '/news-server/settings?everyMinutes=60');
    assert.deepEqual([asked.status, asked.body.everyMinutes, asked.body.doing], [200, 60, 'restarting']);
    const after = await w.settled();
    assert.ok(after.startedAt! > first.startedAt!);
    assert.match(w.argLines('serve').at(-1)!, /--every 60$/);

    const starts = w.argLines('serve').length;
    assert.equal((await w.control('POST', '/news-server/settings?everyMinutes=60')).body.doing, null, 'the same value cuts no fetch');
    await w.control('POST', '/news-server/settings?everyMinutes=0');
    assert.equal((await w.settled()).everyMinutes, null);
    assert.equal(w.argLines('serve').length, starts + 1);
    assert.doesNotMatch(w.argLines('serve').at(-1)!, /--every/);

    for (const bad of ['settings', 'settings?everyMinutes=', 'settings?everyMinutes=29', 'settings?everyMinutes=1441', 'settings?everyMinutes=1.5', 'delete-old?days=0', 'delete-old']) {
      const r = await w.control('POST', `/news-server/${bad}`);
      assert.deepEqual([r.status, r.body.code], [409, 'bad_input'], bad);
    }
    assert.equal((await w.view()).everyMinutes, null);
  });

  it('while news comes from another server, a setting is saved and nothing starts, and Remove works', { timeout: 90_000 }, async () => {
    const w = await world({ program: true });
    await w.start();
    const saved = await w.control('POST', '/news-server/settings?everyMinutes=360');
    assert.deepEqual([saved.status, saved.body.everyMinutes, saved.body.doing, saved.body.running], [200, 360, null, 'off']);
    for (const route of ['restart', 'delete-old?days=7']) {
      const r = await w.control('POST', `/news-server/${route}`);
      assert.deepEqual([r.status, r.body.code], [409, 'news_server_not_in_use'], route);
    }
    assert.equal(w.storePid(), null);
    assert.deepEqual(w.argLines('serve'), []);
    assert.equal((await w.control('POST', '/news-server/remove?deleteData=0')).status, 200);
  });

  it('delete old news runs while the server is stopped, and it comes back also after a failure', { timeout: 90_000 }, async () => {
    const w = await world({ own: true, program: true });
    await w.start();
    await w.settled();
    const prune = async (days: number) => {
      const r = await w.control('POST', `/news-server/delete-old?days=${days}`);
      assert.deepEqual([r.status, r.body.doing], [200, 'deleting']);
      return w.settled();
    };
    // A store with no news is not opened, or its folder would count as set up.
    assert.equal((await prune(7)).deleted, 0);
    assert.deepEqual(w.argLines('prune'), []);
    fs.writeFileSync(path.join(w.app, 'store', 'news.db'), 'news');

    const done = await prune(30);
    assert.deepEqual([done.deleted, done.fault], [42, null]);
    assert.equal(w.argLines('prune').at(-1), `prune --older-than 30 --home ${path.join(w.app, 'store')} --json`);

    w.knob('prune', JSON.stringify({ ok: false, code: 'no_ingest_yet', message: 'Nothing has been fetched yet.' }));
    assert.deepEqual([(await prune(90)).deleted, (await w.view()).fault], [0, null]);
    w.knob('prune', JSON.stringify({ ok: false, code: 'store_busy', message: 'Another process is fetching.' }));
    assert.deepEqual((await prune(7)).fault, { code: 'store_busy', message: 'Another process is fetching.' });
  });

  it('settings, restart and delete answer at once while a fetch runs', { timeout: 120_000 }, async () => {
    const w = await world({ own: true, program: true });
    w.knob('fetching');
    await w.start();
    await w.settled();
    for (const route of ['settings?everyMinutes=60', 'restart', 'delete-old?days=30']) {
      const from = Date.now();
      assert.equal((await w.control('POST', `/news-server/${route}`)).status, 200, route);
      assert.ok(Date.now() - from < 5_000, route);
    }
    assert.equal((await w.view()).doing, 'deleting');
    const busy = await w.control('POST', '/news-server/remove?deleteData=1');
    assert.equal(busy.body.code, 'news_server_in_use');
    w.drop('fetching');
    await w.settled();
  });

  it('why it stopped is read from this start alone', { timeout: 90_000 }, async () => {
    const w = await world({ own: true, program: true });
    fs.mkdirSync(path.join(w.app, 'logs'), { recursive: true });
    fs.writeFileSync(path.join(w.app, 'logs', 'store.log'), `${JSON.stringify({ ok: false, code: 'from_before', message: 'An old start.' })}\n`);
    await w.start();
    await w.settled();
    const after = async (says: string) => {
      w.knob('crash', says);
      await w.control('POST', '/news-server/restart');
      return until('it to fail', async () => {
        const s = await w.view();
        return s.doing === null && s.running === 'failed' && s;
      });
    };
    const silent = await after('Error: boom\n');
    assert.deepEqual([silent.fault, silent.startedAt], [null, null]);
    assert.deepEqual((await after(`${JSON.stringify({ ok: false, code: 'error', message: 'listen EADDRINUSE' })}\n`)).fault, { code: 'error', message: null });
    assert.deepEqual((await after(`${JSON.stringify({ ok: false, code: 'store_too_old', message: 'Saved by a newer version.' })}\n`)).fault, { code: 'store_too_old', message: 'Saved by a newer version.' });
    w.drop('crash');
    await w.control('POST', '/news-server/restart');
    assert.equal((await w.settled()).fault, null);
  });

  it('a news server that answers after the wait is still called ready', { timeout: 90_000 }, async () => {
    const w = await world({ own: true, program: true, env: { MERA_NEWS_STORE_READY_MS: '300' } });
    w.knob('slow');
    await w.start();
    assert.equal(await w.storeState(), 'starting', 'the pod did not wait for it');
    w.drop('slow');
    await until('the news server', async () => (await w.storeState()) === 'ready');
    assert.match(w.output(), /did not answer in 0\.3 s/);
  });

  it('a set up that fails is tried again by itself', { timeout: 90_000 }, async () => {
    const w = await world({ own: true, program: true });
    const marker = path.join(w.app, 'store-config-fails');
    fs.writeFileSync(marker, '');
    await w.start();
    assert.equal((await w.view()).running, 'failed');
    fs.rmSync(marker);
    await until('the news server', async () => (await w.storeState()) === 'ready', 20_000);
  });

  it('status says the state in plain words', { timeout: 60_000 }, async () => {
    const w = await world({ program: true });
    const says = async () => (await w.cmd('status')).stdout.split('\n').slice(1, -1);
    // The fake data server is on this computer, as a news server run by hand is.
    assert.deepEqual(await says(), ['News comes from your news server.', 'The news server is downloaded. News does not come from it.']);
    fs.rmSync(path.join(w.app, 'news-server'), { recursive: true });
    assert.deepEqual((await says()).slice(1), ['The news server is not downloaded.']);
    const { storePort } = JSON.parse(fs.readFileSync(path.join(w.app, 'launcher.json'), 'utf8'));
    fs.writeFileSync(path.join(w.podHome, 'pod.json'), JSON.stringify({ dataServer: { url: `http://127.0.0.1:${storePort}` } }));
    assert.deepEqual(await says(), [
      'News comes from your news server. It is missing from this computer, so there is no new news yet. Its sources and news are kept.',
      'The news server is not downloaded.',
    ]);
    fs.rmSync(path.join(w.app, 'versions', VERSION, 'news-server.json'));
    assert.deepEqual(await says(), ['News comes from your news server, but it does not run on this computer, so there is no new news. Choose another news server on the website.']);
    const json = JSON.parse((await w.cmd('status', '--json')).stdout);
    assert.equal(json.newsServer.state, 'unsupported');
  });
});

import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { acquireLock } from 'mera-news-pod/embed';
import { defaultSchemaPath, startFakeDataServer, type FakeDataServer } from 'mera-news-pod/testing';
import { setup } from '../src/launcher/setup';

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
    assert.ok(fs.existsSync(path.join(dist, 'server.cjs')), 'run npm run build first');
    const sources = Math.max(newest(path.join(pkg, 'src')), newest(path.join(repo, 'packages/mcp/src')), newest(path.join(repo, 'packages/web/src')));
    assert.ok(fs.statSync(path.join(dist, 'server.cjs')).mtimeMs >= sources, 'the bundle is older than its sources: run npm run build');

    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mera-launcher-')));
    const home = path.join(root, 'home');
    app = path.join(root, 'app');
    podHome = path.join(root, 'pod');
    const versionDir = path.join(app, 'versions', VERSION);
    fs.mkdirSync(home, { recursive: true });
    fs.mkdirSync(path.join(versionDir, 'server'), { recursive: true });
    for (const f of ['server.cjs', 'mcp-plugin.cjs', 'web-plugin.cjs']) fs.copyFileSync(path.join(dist, f), path.join(versionDir, 'server', f));
    fs.cpSync(path.join(dist, 'web'), path.join(versionDir, 'server', 'web'), { recursive: true });
    fs.mkdirSync(path.join(versionDir, 'node', 'bin'), { recursive: true });
    fs.symlinkSync(process.execPath, path.join(versionDir, 'node', 'bin', 'node'));
    const storeCli = path.join(versionDir, 'store', 'local', 'dist', 'cli.mjs');
    fs.mkdirSync(path.dirname(storeCli), { recursive: true });
    fs.writeFileSync(storeCli, `import ${JSON.stringify(pathToFileURL(path.join(__dirname, 'fixtures', 'store-cli.mjs')).href)};\n`);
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

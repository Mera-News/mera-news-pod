import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { agentCommand, appHome, appPaths, askLauncher, controlRequest, installed, newsServerCli, newsServerNeed, pointCurrent, readLauncherState, readRun, supervised } from '../src/app-home';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'app-home-'));

test('appHome follows the override, then the platform', () => {
  assert.equal(appHome({ MERA_NEWS_APP_HOME: '/x' }, 'linux', '/h'), '/x');
  assert.equal(appHome({}, 'darwin', '/Users/a'), '/Users/a/.mera-news');
  assert.equal(appHome({}, 'linux', '/home/a'), '/home/a/.mera-news');
  assert.equal(appHome({ LOCALAPPDATA: 'C:\\Users\\Ann Lee\\AppData\\Local' }, 'win32', 'C:\\Users\\Ann Lee'), 'C:\\Users\\Ann Lee\\AppData\\Local\\Mera News');
});

test('appPaths names the files per platform', () => {
  const p = appPaths('/a', 'linux');
  assert.equal(p.launcher, '/a/mera-news');
  assert.equal(p.hidden, '/a/mera-news');
  assert.equal(p.runFile, '/a/run.json');
  assert.equal(p.pendingUpdate, '/a/pending-update');
  assert.equal(p.lock, '/a/launcher.lock.db');
  assert.equal(p.newsServer, '/a/news-server');
  const w = appPaths('C:\\a b', 'win32');
  assert.equal(w.launcher, 'C:\\a b\\mera-news.cmd');
  assert.equal(w.hidden, 'C:\\a b\\mera-news.vbs');
  assert.equal(w.storeHome, 'C:\\a b\\store');
});

test('installed is the launcher file existing', () => {
  const d = tmp();
  assert.equal(installed(d, 'linux'), false);
  fs.writeFileSync(path.join(d, 'mera-news'), '');
  assert.equal(installed(d, 'linux'), true);
});

test('readLauncherState copes with missing, broken and valid files', () => {
  const d = tmp();
  assert.deepEqual(readLauncherState(d), { storePort: null, ownSources: false, update: null });
  fs.writeFileSync(path.join(d, 'launcher.json'), '{nope');
  fs.writeFileSync(path.join(d, 'update.json'), 'null');
  assert.deepEqual(readLauncherState(d), { storePort: null, ownSources: false, update: null });
  fs.writeFileSync(path.join(d, 'launcher.json'), JSON.stringify({ storePort: 4455 }));
  const u = { current: '1.0.0', latest: '1.1.0', failed: null, checkedAt: 'x' };
  fs.writeFileSync(path.join(d, 'update.json'), JSON.stringify(u));
  // A version's news server alone is not the program: it has to be in the news-server folder.
  needs(d, { id: 'abc123', bytes: 10, unpackedBytes: 20, modelBytes: 30 });
  assert.deepEqual(readLauncherState(d), { storePort: 4455, ownSources: false, update: { ...u, newsServer: null } });
  const cli = path.join(d, 'news-server', 'abc123', 'local', 'dist', 'cli.mjs');
  fs.mkdirSync(path.dirname(cli), { recursive: true });
  fs.writeFileSync(cli, '');
  assert.equal(newsServerCli(d), cli);
  assert.deepEqual(readLauncherState(d), { storePort: 4455, ownSources: true, update: { ...u, newsServer: null } });
  fs.writeFileSync(path.join(d, 'update.json'), JSON.stringify({ ...u, newsServer: { id: 'def456', bytes: 76 } }));
  assert.deepEqual(readLauncherState(d).update?.newsServer, { id: 'def456', bytes: 76 });
  for (const bad of [{ id: '../x', bytes: 1 }, { id: 'a', bytes: 0 }, { id: 'a' }, 'a', 7]) {
    fs.writeFileSync(path.join(d, 'update.json'), JSON.stringify({ ...u, newsServer: bad }));
    assert.equal(readLauncherState(d).update?.newsServer, null, JSON.stringify(bad));
  }
});

/** Writes current/news-server.json, as an installed version carries it. */
function needs(app: string, need: unknown) {
  fs.mkdirSync(path.join(app, 'current'), { recursive: true });
  fs.writeFileSync(path.join(app, 'current', 'news-server.json'), typeof need === 'string' ? need : JSON.stringify(need));
}

test('newsServerNeed refuses a broken file and an id that is not a plain name', () => {
  const d = tmp();
  const dir = path.join(d, 'current');
  const good = { id: '2cfd05eb763c', bytes: 76391699, unpackedBytes: 290414108, modelBytes: 135392016 };
  assert.equal(newsServerNeed(dir), null);
  assert.equal(newsServerCli(d), null);
  needs(d, good);
  assert.deepEqual(newsServerNeed(dir), good);
  assert.equal(newsServerCli(d), null);
  for (const bad of ['{nope', 'null', { ...good, id: '../up' }, { ...good, id: 'A' }, { ...good, id: '' }, { ...good, id: 'a'.repeat(41) }, { ...good, id: 7 }, { ...good, bytes: 0 }, { ...good, unpackedBytes: 1.5 }, { ...good, modelBytes: '1' }]) {
    needs(d, bad);
    assert.equal(newsServerNeed(dir), null, JSON.stringify(bad));
  }
});

test('askLauncher is false unsupervised and sends the exact message when supervised', () => {
  const env = process.env.MERA_NEWS_LAUNCHER;
  const send = process.send;
  const connected = Object.getOwnPropertyDescriptor(process, 'connected');
  try {
    delete process.env.MERA_NEWS_LAUNCHER;
    process.send = undefined;
    assert.equal(supervised(), false);
    assert.equal(askLauncher({ meraNews: 'restart' }), false);
    const sent: unknown[] = [];
    process.env.MERA_NEWS_LAUNCHER = '1';
    process.send = ((m: unknown) => sent.push(m)) as unknown as typeof process.send;
    Object.defineProperty(process, 'connected', { value: true, configurable: true, writable: true });
    assert.equal(askLauncher({ meraNews: 'uninstall', deleteData: true }), true);
    assert.deepEqual(sent, [{ meraNews: 'uninstall', deleteData: true }]);
    // After the launcher went away the channel is closed: nothing is sent.
    Object.defineProperty(process, 'connected', { value: false, configurable: true, writable: true });
    assert.equal(askLauncher({ meraNews: 'restart' }), false);
    assert.equal(sent.length, 1);
  } finally {
    if (connected) Object.defineProperty(process, 'connected', connected);
    else delete (process as { connected?: boolean }).connected;
    if (env === undefined) delete process.env.MERA_NEWS_LAUNCHER;
    else process.env.MERA_NEWS_LAUNCHER = env;
    process.send = send;
  }
});

test('agentCommand per platform', () => {
  assert.deepEqual(agentCommand('/a', 'darwin'), { command: '/a/mera-news', args: ['mcp'] });
  assert.deepEqual(agentCommand('C:\\a', 'win32'), {
    command: 'C:\\a\\current\\node\\node.exe',
    args: ['C:\\a\\current\\server\\server.cjs', 'mcp'],
  });
});

test('pointCurrent swaps the link and leaves no temp link', { skip: process.platform === 'win32' }, () => {
  const d = tmp();
  fs.mkdirSync(path.join(d, 'versions', '1'), { recursive: true });
  fs.mkdirSync(path.join(d, 'versions', '2'), { recursive: true });
  pointCurrent(d, path.join(d, 'versions', '1'));
  assert.equal(fs.readlinkSync(path.join(d, 'current')), path.join(d, 'versions', '1'));
  pointCurrent(d, path.join(d, 'versions', '2'));
  assert.equal(fs.readlinkSync(path.join(d, 'current')), path.join(d, 'versions', '2'));
  assert.deepEqual(fs.readdirSync(d).sort(), ['current', 'versions']);
});

test('readRun is null for a dead pid or a broken file and the content for a live one', () => {
  const d = tmp();
  assert.equal(readRun(d), null);
  const run = { pid: process.pid, version: '1', controlPort: 1, token: 't', storePid: null };
  fs.writeFileSync(path.join(d, 'run.json'), JSON.stringify(run));
  assert.deepEqual(readRun(d), run);
  fs.writeFileSync(path.join(d, 'run.json'), JSON.stringify({ ...run, pid: 2 ** 22 + 12345 }));
  assert.equal(readRun(d), null);
  fs.writeFileSync(path.join(d, 'run.json'), '{');
  assert.equal(readRun(d), null);
  // kill(0) and kill(-n) reach a process group and always succeed: never a running launcher.
  for (const pid of [0, -1]) {
    fs.writeFileSync(path.join(d, 'run.json'), JSON.stringify({ ...run, pid }));
    assert.equal(readRun(d), null);
  }
});

test('controlRequest sends the bearer token and no Origin', async () => {
  const seen: http.IncomingHttpHeaders[] = [];
  const server = http.createServer((req, res) => {
    seen.push(req.headers);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ method: req.method, url: req.url }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const d = tmp();
    const port = (server.address() as { port: number }).port;
    fs.writeFileSync(path.join(d, 'run.json'), JSON.stringify({ pid: process.pid, version: '1', controlPort: port, token: 'secret', storePid: null }));
    assert.deepEqual(await controlRequest(d, 'POST', '/stop'), { method: 'POST', url: '/stop' });
    assert.equal(seen[0].authorization, 'Bearer secret');
    assert.equal(seen[0].origin, undefined);
    fs.rmSync(path.join(d, 'run.json'));
    await assert.rejects(controlRequest(d, 'GET', '/status'));
  } finally {
    server.close();
  }
});

/** A launcher's control server: run.json in a temporary app folder, and what it was asked. */
async function launcher(t: { after: (fn: () => void) => void }, answer: (url: string) => { status?: number; body: string }) {
  const server = http.createServer((req, res) => {
    const a = answer(req.url ?? '');
    res.writeHead(a.status ?? 200, { 'content-type': 'application/json' }).end(a.body);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => void server.close());
  const d = tmp();
  fs.writeFileSync(path.join(d, 'run.json'), JSON.stringify({ pid: process.pid, version: '1', controlPort: (server.address() as { port: number }).port, token: 'secret', storePid: null }));
  return d;
}

test('controlRequest works after the global fetch is replaced', async (t) => {
  const d = await launcher(t, () => ({ body: '{"ok":1}' }));
  const real = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('blocked');
  };
  t.after(() => void (globalThis.fetch = real));
  // The pod installs its guard before it loads a plugin, so the module is loaded again under it.
  delete require.cache[require.resolve('../src/app-home')];
  const loaded = require('../src/app-home') as typeof import('../src/app-home');
  assert.deepEqual(await loaded.controlRequest(d, 'GET', '/status'), { ok: 1 });
});

test('a refusal from the launcher keeps its code, message and next step', async (t) => {
  const refusal = { code: 'news_server_in_use', message: 'Your news comes from this news server.', next: 'Choose another source for your news first.' };
  const d = await launcher(t, (url) => (url === '/a' ? { status: 409, body: JSON.stringify(refusal) } : { status: 500, body: 'oops' }));
  await assert.rejects(controlRequest(d, 'POST', '/a'), (e: Error & { code?: string; next?: string }) => e.code === refusal.code && e.message === refusal.message && e.next === refusal.next);
  await assert.rejects(controlRequest(d, 'POST', '/b'), (e: Error & { code?: string }) => e.message === 'The launcher answered 500.' && e.code === undefined);
});

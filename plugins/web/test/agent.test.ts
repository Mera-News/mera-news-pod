import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, test } from 'node:test';
import type { PodServices } from 'mera-news-pod/plugin-api';
import { siteLink } from '../src/link';
import { run, STATUS } from './helpers';

export const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'web-ws-b-'));

async function signedIn(services: Partial<PodServices>, before?: (dataDir: string) => void, status?: () => Promise<any>) {
  // The status also says where setup is.
  const setup = { state: async () => ({ done: true, step: 'ending' }) } as unknown as PodServices['setup'];
  const r = await run({ services: { setup, ...services }, before, status });
  const code = /#c=(.+)$/.exec(siteLink(r.dataDir))![1];
  const { session } = JSON.parse((await r.session(code)).body);
  const auth = { 'x-mera-site': '2', authorization: `Bearer ${session}` };
  const call = async (p: string, method: string, body?: unknown) => {
    const res = await r.request({ path: p, method, headers: { ...auth, ...(method === 'POST' ? { origin: r.origin(), 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: JSON.parse(res.body || 'null'), raw: res.body };
  };
  return { r, get: (p: string) => call(p, 'GET'), post: (p: string, b: unknown = {}) => call(p, 'POST', b) };
}

/** Env and process.send put back after each test. */
const saved = { home: process.env.MERA_NEWS_APP_HOME, launcher: process.env.MERA_NEWS_LAUNCHER, send: process.send, connected: process.connected };
afterEach(() => {
  for (const [k, v] of [['MERA_NEWS_APP_HOME', saved.home], ['MERA_NEWS_LAUNCHER', saved.launcher]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  process.send = saved.send;
  (process as { connected: boolean }).connected = saved.connected;
});
/** Pretends this process is run by the launcher; returns what it was sent. */
function supervise(app: string) {
  const sent: unknown[] = [];
  process.env.MERA_NEWS_APP_HOME = app;
  process.env.MERA_NEWS_LAUNCHER = '1';
  process.send = ((m: unknown) => (sent.push(m), true)) as typeof process.send;
  (process as { connected: boolean }).connected = true;
  return sent;
}

const podJson = (home: string, port: unknown) =>
  fs.writeFileSync(path.join(home, 'pod.json'), JSON.stringify({ plugins: [{ package: '/x/web-plugin.cjs', config: { port: 1 } }, { package: '/x/mcp-plugin.cjs', config: { port } }] }));
const tokenFile = (dataDir: string) => path.join(dataDir, '..', 'mcp', 'token');

test('the command is null until the launcher is installed, and the address comes from the pod.json port', async () => {
  const app = tmp();
  process.env.MERA_NEWS_APP_HOME = app;
  const { r, get } = await signedIn({}, (dataDir) => podJson(path.resolve(dataDir, '..', '..', '..'), 8123));
  try {
    const none = (await get('/api/agent/')).body;
    assert.equal(none.command, null);
    assert.deepEqual(none.args, []);
    assert.equal(none.mcpUrl, 'http://127.0.0.1:8123/mcp');
    assert.match(none.mcpb, /mera-news\.mcpb$/);
    fs.writeFileSync(path.join(app, process.platform === 'win32' ? 'mera-news.cmd' : 'mera-news'), '');
    const some = (await get('/api/agent/')).body;
    assert.ok(some.command);
    assert.ok(some.args.length > 0);
  } finally {
    await r.stop();
  }
});

test('an mcp entry listed by its folder and with no port is reached on the default port of the plugin', async () => {
  const { r, get } = await signedIn({}, (dataDir) =>
    fs.writeFileSync(path.join(path.resolve(dataDir, '..', '..', '..'), 'pod.json'), JSON.stringify({ plugins: [{ package: '/x/mera-news-pod/plugins/mcp' }] })),
  );
  try {
    assert.equal((await get('/api/agent/')).body.mcpUrl, 'http://127.0.0.1:8787/mcp');
  } finally {
    await r.stop();
  }
});

test('mcpUrl is null when pod.json lists no port', async () => {
  const { r, get } = await signedIn({}, (dataDir) => podJson(path.resolve(dataDir, '..', '..', '..'), 'x'));
  try {
    assert.equal((await get('/api/agent/')).body.mcpUrl, null);
  } finally {
    await r.stop();
  }
});

test('the token is answered to a POST only, and never through a link', { skip: process.platform === 'win32' }, async () => {
  const { r, get, post } = await signedIn({}, (dataDir) => {
    fs.mkdirSync(path.dirname(tokenFile(dataDir)), { recursive: true });
    fs.writeFileSync(tokenFile(dataDir), 'tok-123\n', { mode: 0o600 });
  });
  try {
    assert.equal((await get('/api/agent/token/')).status, 405);
    assert.deepEqual((await post('/api/agent/token/')).body, { token: 'tok-123' });
    const real = path.join(r.home, 'elsewhere');
    fs.writeFileSync(real, 'stolen\n', { mode: 0o600 });
    fs.rmSync(tokenFile(r.dataDir));
    fs.symlinkSync(real, tokenFile(r.dataDir));
    const res = await post('/api/agent/token/');
    assert.equal(res.body.error, 'no_token');
    assert.ok(!res.raw.includes('stolen'));
  } finally {
    await r.stop();
  }
});

test('with no token file the answer says to start Mera News once', async () => {
  const { r, post } = await signedIn({});
  try {
    const res = await post('/api/agent/token/');
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'no_token');
  } finally {
    await r.stop();
  }
});

test('an agent on this computer is found, connected with its own command and then left out of the first run', { skip: process.platform === 'win32' }, async () => {
  const app = tmp();
  const home = tmp();
  const bin = path.join(home, '.local', 'bin');
  const log = path.join(home, 'ran');
  fs.mkdirSync(bin, { recursive: true });
  const agent = (name: string, end: string) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\n${end}\n`, { mode: 0o755 });
  agent('claude', 'exit 0');
  agent('codex', 'echo broken >&2; exit 1');
  const old = { HOME: process.env.HOME, PATH: process.env.PATH };
  Object.assign(process.env, { HOME: home, PATH: '/usr/bin:/bin', MERA_NEWS_APP_HOME: app });
  const { r, get, post } = await signedIn({});
  try {
    assert.deepEqual((await get('/api/agent/apps/')).body, { apps: [] }, 'nothing to connect before Mera News is installed');
    const launcher = path.join(app, 'mera-news');
    fs.writeFileSync(launcher, '');
    const { apps } = (await get('/api/agent/apps/')).body;
    assert.ok(apps.includes('claude-code') && apps.includes('codex'), String(apps));
    for (const id of ['nope', '__proto__', '../claude', 7]) assert.equal((await post('/api/agent/connect/', { id })).status, 400, String(id));
    assert.equal(fs.existsSync(log), false, 'an unknown id runs nothing');
    assert.equal((await post('/api/agent/connect/', { id: 'codex' })).body.error, 'agent_not_connected');
    assert.equal((await get('/api/status/')).body.agent, false);
    assert.deepEqual((await post('/api/agent/connect/', { id: 'claude-code' })).body, { connected: true });
    assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['mcp', 'add', '--scope', 'user', 'mera-news', '--', launcher, 'mcp']);
    assert.equal((await get('/api/status/')).body.agent, true);
    agent('claude', 'echo "MCP server mera-news already exists in user config" >&2; exit 1');
    assert.deepEqual((await post('/api/agent/connect/', { id: 'claude-code' })).body, { connected: true }, 'added before counts');
  } finally {
    Object.assign(process.env, old);
    await r.stop();
  }
});

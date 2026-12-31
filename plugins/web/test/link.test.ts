import assert from 'node:assert/strict';
import { chmodSync, existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import type { PodServices } from 'mera-news-pod/plugin-api';
import { MAX_SESSIONS, SESSION_IDLE_MS } from '../src';
import { LINK_TTL_MS, mintCode, readPrivate, siteLink } from '../src/link';
import { run as runPlugin, STATUS } from './helpers';

// The status also says where setup is.
const setup = { state: async () => ({ done: true, step: 'ending' }) } as unknown as PodServices['setup'];
// The version comes from the install's own files: these, never the ones in this computer's home folder.
process.env.MERA_NEWS_APP_HOME = mkdtempSync(path.join(tmpdir(), 'web-link-app-'));
writeFileSync(path.join(process.env.MERA_NEWS_APP_HOME, 'update.json'), JSON.stringify({ current: '9.8.7' }));
const run = (opts: Parameters<typeof runPlugin>[0] = {}) => runPlugin({ ...opts, services: { setup, ...opts.services } });
const codeOf = (url: string) => /#c=(.+)$/.exec(url)![1];
const key = (dataDir: string) => readFileSync(path.join(dataDir, 'link-key'), 'utf8').trim();

test('a link opens one session, which reads the status; the code then works no more', async () => {
  const r = await run();
  try {
    const url = siteLink(r.dataDir);
    assert.match(url, new RegExp(`^http://127\\.0\\.0\\.1:${r.port()}/#c=v1\\.`));
    const res = await r.session(codeOf(url));
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    const { session } = JSON.parse(res.body);
    const status = await r.request({ path: '/api/status/', headers: { 'x-mera-site': '2', authorization: `Bearer ${session}` } });
    assert.equal(status.status, 200);
    // The site adds the first-run step (a pod with facts has none left), who picks, and the version.
    const { version, ...rest } = JSON.parse(status.body);
    assert.equal(version, '9.8.7');
    assert.deepEqual(rest, { ...STATUS, agent: false, firstRun: { step: 'done', setup: { done: true, step: 'ending' } } });
    assert.equal((await r.session(codeOf(url))).status, 401, 'a code works once');
    for (const f of ['link-key', 'address.json']) {
      const stat = lstatSync(path.join(r.dataDir, f));
      assert.ok(stat.isFile() && (stat.mode & 0o077) === 0, `${f} is a plain file only its owner reads`);
    }
  } finally {
    await r.stop();
  }
  assert.ok(!existsSync(path.join(r.dataDir, 'address.json')), 'a stopped site has no address');
  assert.throws(() => siteLink(r.dataDir), /not running/);
});

test('expired, foreign, malformed and pre-restart codes are refused, and an open session outlives a restart', async () => {
  const r = await run();
  try {
    assert.equal((await r.session(mintCode(key(r.dataDir), Date.now() - LINK_TTL_MS - 1))).status, 401, 'expired');
    assert.equal((await r.session(mintCode('another key'))).status, 401, 'signed with another key');
    const good = mintCode(key(r.dataDir));
    const forged = `${good.slice(0, 3)}9${good.slice(4)}`;
    for (const bad of [forged, 'v1.x', '', 'v2' + good.slice(2), good + 'x', 42, null, { code: good }]) {
      assert.equal((await r.session(bad as string)).status, 401, JSON.stringify(bad));
    }
    const before = mintCode(key(r.dataDir));
    const { session } = JSON.parse((await r.session(mintCode(key(r.dataDir)))).body);
    const file = path.join(r.dataDir, 'sessions.json');
    assert.equal(Object.keys(JSON.parse(readFileSync(file, 'utf8'))).length, 1, 'a new session is saved at once, before any stop');
    await r.plugin.stop();
    await r.plugin.start();
    assert.equal((await r.session(before)).status, 401, 'a code from before the restart');
    assert.equal((await r.request({ path: '/api/status/', headers: { authorization: `Bearer ${session}` } })).status, 200, 'a session from before the restart');
    const stat = lstatSync(file);
    assert.ok(stat.isFile() && (stat.mode & 0o077) === 0, 'sessions.json is a plain file only its owner reads');
    assert.ok(!readFileSync(file, 'utf8').includes(session), 'only a digest of the session is written');
    assert.equal((await r.session(codeOf(siteLink(r.dataDir)))).status, 200);
  } finally {
    await r.stop();
  }
});

test(`at most ${MAX_SESSIONS} sessions: one more ends the least recently used`, async () => {
  const r = await run();
  try {
    const open = async () => JSON.parse((await r.session(codeOf(siteLink(r.dataDir)))).body).session as string;
    const status = (s: string) => r.request({ path: '/api/status/', headers: { authorization: `Bearer ${s}` } }).then((x) => x.status);
    const sessions: string[] = [];
    for (let i = 0; i < MAX_SESSIONS; i++) sessions.push(await open());
    assert.equal(await status(sessions[0]), 200); // now the most recently used
    sessions.push(await open());
    assert.equal(await status(sessions[1]), 401, 'the least recently used went');
    assert.equal(await status(sessions[0]), 200);
    assert.equal(await status(sessions[MAX_SESSIONS]), 200);
  } finally {
    await r.stop();
  }
});

test('a session left unused ends', async () => {
  const r = await run();
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  try {
    const { session } = JSON.parse((await r.session(codeOf(siteLink(r.dataDir)))).body);
    const status = () => r.request({ path: '/api/status/', headers: { authorization: `Bearer ${session}` } }).then((x) => x.status);
    mock.timers.tick(SESSION_IDLE_MS - 1000);
    assert.equal(await status(), 200, 'use keeps it alive');
    mock.timers.tick(SESSION_IDLE_MS + 1);
    assert.equal(await status(), 401);
    // Saved, then left unused past the limit while the pod was stopped: the restart does not bring it back.
    const { session: later } = JSON.parse((await r.session(codeOf(siteLink(r.dataDir)))).body);
    await r.plugin.stop();
    mock.timers.tick(SESSION_IDLE_MS + 1);
    await r.plugin.start();
    assert.equal((await r.request({ path: '/api/status/', headers: { authorization: `Bearer ${later}` } })).status, 401, 'idle past the limit across a restart');
  } finally {
    mock.timers.reset();
    await r.stop();
  }
});

test('nothing secret or typed reaches the log', async () => {
  let fail = false;
  const r = await run({
    status: async () => {
      if (fail) throw new Error('a failure that quotes Lives in Utrecht');
      return STATUS;
    },
  });
  const said: string[] = [];
  try {
    const url = siteLink(r.dataDir);
    said.push(codeOf(url), key(r.dataDir));
    const { session } = JSON.parse((await r.session(codeOf(url))).body);
    said.push(session);
    await r.session(codeOf(url));
    await r.request({ path: '/api/session/', method: 'POST', headers: { origin: r.origin(), 'content-type': 'application/json' }, body: '{"code":"Lives in Utrecht"}' });
    fail = true;
    assert.equal((await r.request({ path: '/api/status/', headers: { authorization: `Bearer ${session}` } })).status, 500);
    assert.ok(r.logs.some((l) => l === 'A website request failed.'));
  } finally {
    await r.stop();
  }
  for (const line of r.logs) for (const secret of [...said, 'Utrecht']) assert.ok(!line.includes(secret), line);
});

test('a broken or foreign sessions file starts with no sessions, and the site still opens', async () => {
  const r = await run();
  try {
    const { session } = JSON.parse((await r.session(codeOf(siteLink(r.dataDir)))).body);
    await r.plugin.stop();
    writeFileSync(path.join(r.dataDir, 'sessions.json'), '{not json', { mode: 0o600 });
    await r.plugin.start();
    assert.equal((await r.request({ path: '/api/status/', headers: { authorization: `Bearer ${session}` } })).status, 401);
    assert.equal((await r.session(codeOf(siteLink(r.dataDir)))).status, 200);
  } finally {
    await r.stop();
  }
});

test('sign out ends every tab on this computer, across a restart too', async () => {
  const r = await run();
  try {
    const open = async () => JSON.parse((await r.session(codeOf(siteLink(r.dataDir)))).body).session as string;
    const status = (s: string) => r.request({ path: '/api/status/', headers: { authorization: `Bearer ${s}` } }).then((x) => x.status);
    const [a, b] = [await open(), await open()];
    const out = await r.request({ method: 'POST', path: '/api/sign-out/', headers: { authorization: `Bearer ${a}`, origin: r.origin(), 'content-type': 'application/json' }, body: '{}' });
    assert.equal(out.status, 200);
    assert.equal(await status(a), 401);
    assert.equal(await status(b), 401);
    await r.plugin.stop();
    await r.plugin.start();
    assert.equal(await status(b), 401, 'a restart does not bring them back');
    assert.equal(await status(await open()), 200, 'a new link still opens a tab');
  } finally {
    await r.stop();
  }
});

test('a file other users can read passes on win32 and is refused elsewhere', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'private-'));
  const file = path.join(dir, 'key');
  writeFileSync(file, 'secret\n', { mode: 0o644 });
  chmodSync(file, 0o644);
  try {
    assert.equal(readPrivate(file, 'win32'), 'secret');
    assert.throws(() => readPrivate(file, 'darwin'), /can be read by other users/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The site before 0.4.26 sends no mark. It can only be moved off its own code by a change of page: its
// pages go to /start/ on an unfinished step, and its /start/ goes home on a finished one.
test('a tab of the old site is told the step that makes it change page, whichever page it is on', async () => {
  for (const [done, step] of [[true, 'source'], [false, 'done']] as const) {
    // A pod with no facts and no AI service stands at the welcome.
    const status = done ? undefined : async () => ({ ...STATUS, counts: { ...STATUS.counts, facts: 0 } });
    const r = await runPlugin({ status, services: { setup: { state: async () => ({ done, step: 'ending' }) } as unknown as PodServices['setup'] } });
    try {
      const { session } = JSON.parse((await r.session(codeOf(siteLink(r.dataDir)))).body);
      const read = async (headers: Record<string, string>) => JSON.parse((await r.request({ path: '/api/status/', headers: { authorization: `Bearer ${session}`, ...headers } })).body);
      const now = await read({ 'x-mera-site': '2' });
      assert.equal(now.firstRun.step === 'done', done, 'the site as it is now hears where the first run stands');
      assert.deepEqual((await read({})).firstRun, { step });
    } finally {
      await r.stop();
    }
  }
});

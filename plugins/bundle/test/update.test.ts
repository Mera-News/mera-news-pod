import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pointCurrent } from '../../web/src/app-home';
import { assetName, checkForUpdate, downloadVersion, switchTo, noteRunning, trialFailed, trialPassed, trialPending } from '../src/launcher/update';

const platform = process.platform;
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));

/** A release archive as the release job packs it: the version folder's contents at the root. */
function archive(v: string): Buffer {
  const dir = tmp('update-src-');
  fs.mkdirSync(path.join(dir, 'server'));
  fs.writeFileSync(path.join(dir, 'server', 'server.cjs'), '');
  fs.writeFileSync(path.join(dir, 'VERSION'), `${v}\n`);
  const file = path.join(tmp('update-pack-'), assetName(v, platform));
  if (platform === 'win32') execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', file, '-C', dir, '.']);
  else execFileSync('tar', ['-czf', file, '-C', dir, '.']);
  return fs.readFileSync(file);
}

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

// 1.2.0 is good; 1.3.0's SHA256SUMS names a sum its archive does not have.
const files = new Map<string, Buffer>();
// The news server assets a release lists beside its install archives.
let newsAssets: { name: string; size: number }[] = [];
let latest = '1.2.0';
const seen: http.IncomingHttpHeaders[] = [];
let server: http.Server;
let base = '';

before(async () => {
  for (const [v, broken] of [['1.2.0', false], ['1.3.0', true]] as const) {
    const a = archive(v);
    files.set(`${v}/${assetName(v, platform)}`, a);
    files.set(`${v}/SHA256SUMS`, Buffer.from(`${sha(broken ? Buffer.from('other') : a)}  ${assetName(v, platform)}\n`));
  }
  server = http.createServer((req, res) => {
    seen.push(req.headers);
    const url = req.url ?? '';
    const release = (v: string) => ({
      tag_name: `v${v}`,
      assets: [assetName(v, platform), 'SHA256SUMS', ...newsAssets.map((a) => a.name)].map((name) => ({ name, size: newsAssets.find((a) => a.name === name)?.size, browser_download_url: `${base}/dl/${v}/${name}` })),
    });
    const tag = /\/releases\/(?:latest|tags\/v(.+))$/.exec(url);
    if (url.startsWith('/repos/Mera-News/mera-news-pod/releases/') && tag) {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(release(tag[1] ?? latest)));
    }
    // GitHub answers an asset download with a redirect to its file host.
    if (url.startsWith('/dl/')) {
      res.writeHead(302, { location: `/files/${url.slice(4)}` });
      return res.end();
    }
    const body = files.get(url.slice('/files/'.length));
    if (!body) return res.writeHead(404).end();
    res.end(body);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server.close());

const sent: Headers[] = [];
const fetchImpl: typeof fetch = (input, init) => {
  sent.push(new Headers(init?.headers));
  return fetch(input, init);
};

/** An app home already running 1.1.0, with an older 1.0.0 left over. */
function home(): string {
  const app = tmp('update-app-');
  for (const v of ['1.0.0', '1.1.0']) {
    fs.mkdirSync(path.join(app, 'versions', v), { recursive: true });
    fs.writeFileSync(path.join(app, 'versions', v, 'VERSION'), v);
  }
  pointCurrent(app, path.join(app, 'versions', '1.1.0'), platform);
  return app;
}

const current = (app: string) => path.basename(fs.realpathSync(path.join(app, 'current')));
const update = (app: string) => JSON.parse(fs.readFileSync(path.join(app, 'update.json'), 'utf8'));
const opts = (app: string, version: string) => ({ appHome: app, version, platform, fetchImpl, base });

test('a newer release with this computer\'s asset is offered and recorded', async () => {
  const app = home();
  const u = await checkForUpdate(opts(app, '1.1.0'));
  assert.equal(u.current, '1.1.0');
  assert.equal(u.latest, '1.2.0');
  assert.equal(u.failed, null);
  assert.deepEqual(update(app), u);
  assert.equal((await checkForUpdate(opts(app, '1.2.0'))).latest, null);
  assert.equal((await checkForUpdate({ ...opts(app, '1.1.0'), arch: 'riscv64' })).latest, null);
});

test('the update check and downloads send only User-Agent and Accept', async () => {
  sent.length = 0;
  seen.length = 0;
  const app = home();
  await checkForUpdate(opts(app, '1.1.0'));
  await downloadVersion(opts(app, '1.2.0'));
  assert.ok(sent.length >= 3);
  for (const h of sent) {
    assert.deepEqual([...h.keys()].sort(), ['accept', 'user-agent']);
    assert.equal(h.get('user-agent'), 'mera-news');
  }
  for (const h of seen) {
    assert.equal(h['user-agent'], 'mera-news');
    assert.equal(h.authorization, undefined);
    assert.equal(h.cookie, undefined);
  }
});

test('a verified download switches current, and a passed trial keeps only current and previous', async () => {
  const app = home();
  const dir = await downloadVersion(opts(app, '1.2.0'));
  assert.equal(dir, path.join(app, 'versions', '1.2.0'));
  assert.equal(fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim(), '1.2.0');
  assert.ok(fs.existsSync(path.join(dir, 'server', 'server.cjs')));
  assert.deepEqual(fs.readdirSync(path.join(app, 'versions')).sort(), ['1.0.0', '1.1.0', '1.2.0']);

  switchTo(app, '1.2.0', platform);
  assert.equal(current(app), '1.2.0');
  assert.equal(fs.readFileSync(path.join(app, 'previous'), 'utf8').trim(), '1.1.0');
  assert.equal(trialPending(app), '1.2.0');

  trialPassed(app);
  assert.equal(trialPending(app), null);
  assert.deepEqual(fs.readdirSync(path.join(app, 'versions')).sort(), ['1.1.0', '1.2.0']);
  assert.equal(current(app), '1.2.0');
});

test('what runs now is written at once, so the version that runs is never offered', async () => {
  const app = home();
  noteRunning(app, '1.2.0');
  assert.ok(!fs.existsSync(path.join(app, 'update.json')), 'no check yet, so nothing is known and nothing is said');
  await checkForUpdate(opts(app, '1.1.0'));
  noteRunning(app, '1.2.0');
  assert.deepEqual([update(app).current, update(app).latest], ['1.2.0', null]);
  // A later release already found stays on offer.
  noteRunning(app, '1.1.0');
  fs.writeFileSync(path.join(app, 'update.json'), JSON.stringify({ current: '1.0.0', latest: '1.2.0', failed: null, checkedAt: 'x' }));
  noteRunning(app, '1.1.0');
  assert.deepEqual([update(app).current, update(app).latest, update(app).checkedAt], ['1.1.0', '1.2.0', 'x']);
});

test('a download whose sum does not match is refused and leaves nothing behind', async () => {
  const app = home();
  await assert.rejects(downloadVersion(opts(app, '1.3.0')), /SHA-256/);
  assert.deepEqual(fs.readdirSync(path.join(app, 'versions')).sort(), ['1.0.0', '1.1.0']);
  assert.equal(current(app), '1.1.0');
});

test('a failed trial points current back, records the version, and it is never offered again', async () => {
  const app = home();
  await checkForUpdate(opts(app, '1.1.0'));
  await downloadVersion(opts(app, '1.2.0'));
  switchTo(app, '1.2.0', platform);
  trialFailed(app, platform);
  assert.equal(current(app), '1.1.0');
  assert.equal(trialPending(app), null);
  assert.deepEqual({ ...update(app), checkedAt: null }, { current: '1.1.0', latest: null, failed: '1.2.0', newsServer: null, checkedAt: null });

  const u = await checkForUpdate(opts(app, '1.1.0'));
  assert.equal(u.latest, null);
  assert.equal(u.failed, '1.2.0');

  // A later release is offered again.
  latest = '1.3.0';
  try {
    assert.equal((await checkForUpdate(opts(app, '1.1.0'))).latest, '1.3.0');
  } finally {
    latest = '1.2.0';
  }
});

test('a version that is not plain is never used as a path', async () => {
  const app = home();
  await assert.rejects(downloadVersion(opts(app, '../x')), /Not a version/);
  await assert.rejects(downloadVersion(opts(app, 'v1.2.0')), /Not a version/);
});

// Windows cannot delete a running node.exe, and an AI app's agent keeps an old version's running.
test('a passed trial settles even when an old version cannot be deleted', { skip: platform === 'win32' || process.getuid?.() === 0 }, () => {
  const app = home();
  for (const v of ['1.0.5', '1.2.0']) fs.mkdirSync(path.join(app, 'versions', v));
  const locked = path.join(app, 'versions', '1.0.0', 'node');
  fs.mkdirSync(locked);
  fs.writeFileSync(path.join(locked, 'node'), '');
  fs.chmodSync(locked, 0o500);
  try {
    switchTo(app, '1.2.0', platform);
    trialPassed(app);
    assert.equal(trialPending(app), null);
    // Not under its own name any more, so nothing takes what is left of it for a whole version.
    assert.deepEqual(fs.readdirSync(path.join(app, 'versions')).sort(), ['1.0.0.partial', '1.1.0', '1.2.0']);
  } finally {
    fs.chmodSync(path.join(app, 'versions', '1.0.0.partial', 'node'), 0o700);
  }
});

test('a passed trial deletes nothing when current cannot be read', () => {
  const app = home();
  fs.writeFileSync(path.join(app, 'previous'), '1.0.0\n');
  fs.rmSync(path.join(app, 'current'));
  trialPassed(app);
  assert.deepEqual(fs.readdirSync(path.join(app, 'versions')).sort(), ['1.0.0', '1.1.0']);
});

test('the update check records another news server and its size, and none when the id is the same', async () => {
  const app = home();
  const target = platform === 'win32' ? `win-${process.arch}` : `${platform}-${process.arch}`;
  const asset = (id: string) => ({ name: `news-server-${id}-${target}.${platform === 'win32' ? 'zip' : 'tar.gz'}`, size: 123 });
  const need = { id: 'aaaaaaaaaaaa', bytes: 100, unpackedBytes: 200, modelBytes: 7 };
  fs.writeFileSync(path.join(app, 'versions', '1.1.0', 'news-server.json'), JSON.stringify(need));
  try {
    newsAssets = [asset('bbbbbbbbbbbb')];
    assert.deepEqual((await checkForUpdate(opts(app, '1.1.0'))).newsServer, { id: 'bbbbbbbbbbbb', bytes: 123 });
    // Another write of update.json keeps it.
    trialFailed(app, platform);
    assert.deepEqual(update(app).newsServer, { id: 'bbbbbbbbbbbb', bytes: 123 });
    newsAssets = [asset('aaaaaaaaaaaa')];
    assert.equal((await checkForUpdate(opts(app, '1.1.0'))).newsServer, null);
    newsAssets = [asset('bbbbbbbbbbbb')];
    assert.equal((await checkForUpdate(opts(app, '1.2.0'))).newsServer, null, 'no update is offered');
  } finally {
    newsAssets = [];
  }
});

// The updater people have today, run against a release that also lists news server assets.
const repo = path.resolve(__dirname, '../../..');
const old = (file: string) => {
  try {
    return execFileSync('git', ['-C', repo, 'show', `v0.4.25:${file}`], { stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
};
test('a 0.4.25 updater installs a release with news server assets in it', { skip: !process.env.CI && !old('plugins/bundle/src/launcher/update.ts') && 'no v0.4.25 tag here' }, async () => {
  const dir = fs.realpathSync(tmp('update-old-'));
  for (const f of ['bundle/src/launcher/update.ts', 'web/src/app-home.ts']) {
    fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), old(`plugins/${f}`)!);
  }
  const updater = require(path.join(dir, 'bundle/src/launcher/update.ts')) as typeof import('../src/launcher/update');
  const app = home();
  newsAssets = [{ name: `news-server-aaaaaaaaaaaa-${platform}-${process.arch}.tar.gz`, size: 123 }];
  try {
    assert.equal((await updater.checkForUpdate(opts(app, '1.1.0'))).latest, '1.2.0');
    await updater.downloadVersion(opts(app, '1.2.0'));
    updater.switchTo(app, '1.2.0', platform);
    updater.trialPassed(app);
    assert.equal(current(app), '1.2.0');
  } finally {
    newsAssets = [];
  }
});

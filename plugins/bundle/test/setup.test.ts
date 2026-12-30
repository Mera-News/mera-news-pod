import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { removeIcon, setup } from '../src/launcher/setup';
import { newsServerAsset } from '../src/launcher/update';
import { pack, startReleases } from './fixtures/releases';

const run = promisify(execFile);
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-setup-')));
const posix = process.platform !== 'win32';
// 1x1 PNG; sips scales it to every icon size.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function homes() {
  const root = tmp();
  const home = path.join(root, 'home');
  const app = path.join(root, 'app with space');
  const versionDir = path.join(app, 'versions', '1.2.3');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(versionDir, { recursive: true });
  fs.writeFileSync(path.join(versionDir, 'icon.png'), PNG);
  // The Start Menu lives under APPDATA, so a Windows run points it into the temp folder.
  if (!posix) process.env.APPDATA = path.join(root, 'roaming');
  return { home, app, versionDir };
}

test('setup writes the launcher, the current link, launcher.json and the icon; removeIcon takes the icon away', async () => {
  const { home, app, versionDir } = homes();
  await setup({ appHome: app, versionDir, platform: process.platform, home, icon: true });

  if (posix) {
    const launcher = path.join(app, 'mera-news');
    assert.equal(fs.statSync(launcher).mode & 0o777, 0o755);
    assert.match(fs.readFileSync(launcher, 'utf8'), /^#!\/bin\/sh\n/);
    assert.equal(fs.readlinkSync(path.join(app, 'current')), versionDir);
  } else {
    assert.ok(fs.existsSync(path.join(app, 'mera-news.cmd')));
    assert.match(fs.readFileSync(path.join(app, 'mera-news.vbs'), 'utf8'), /shortcut: VBScript launcher/);
    assert.equal(fs.realpathSync(path.join(app, 'current')), fs.realpathSync(versionDir));
  }
  const { storePort } = JSON.parse(fs.readFileSync(path.join(app, 'launcher.json'), 'utf8'));
  assert.ok(Number.isInteger(storePort) && storePort > 0);
  assert.deepEqual(fs.readdirSync(app).filter((f) => f.includes('.tmp-')), []);

  let icon: string;
  if (process.platform === 'darwin') {
    icon = path.join(home, 'Applications', 'Mera News.app');
    const plist = fs.readFileSync(path.join(icon, 'Contents', 'Info.plist'), 'utf8');
    for (const s of ['<string>news.mera.app</string>', '<key>LSUIElement</key><true/>', '<key>CFBundleExecutable</key><string>Mera News</string>']) assert.ok(plist.includes(s), s);
    const exe = path.join(icon, 'Contents', 'MacOS', 'Mera News');
    assert.equal(fs.statSync(exe).mode & 0o777, 0o755);
    assert.equal(
      fs.readFileSync(exe, 'utf8'),
      `#!/bin/sh
if [ ! -x '${app}/mera-news' ]; then
  [ $# -gt 0 ] || osascript -e 'display alert "Mera News cannot find its folder" message "Put the Mera News folder back where it was, or run the install command again."'
  exit 0
fi
exec '${app}/mera-news' "\${@:-open}"
`,
    );
    assert.ok(fs.statSync(path.join(icon, 'Contents', 'Resources', 'icon.icns')).size > 0);
  } else if (process.platform === 'linux') {
    icon = path.join(home, '.local', 'share', 'applications', 'mera-news.desktop');
    const desktop = fs.readFileSync(icon, 'utf8');
    assert.ok(desktop.includes(`Exec="${app}/mera-news" open\n`));
    assert.ok(desktop.includes(`Icon=${app}/current/icon.png\n`));
  } else {
    icon = path.join(process.env.APPDATA!, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Mera News.lnk');
  }
  assert.ok(fs.existsSync(icon));
  removeIcon({ appHome: app, platform: process.platform, home });
  assert.equal(fs.existsSync(icon), false);
});

test('a second setup keeps the store port and moves current to the new version', async () => {
  const { home, app, versionDir } = homes();
  await setup({ appHome: app, versionDir, platform: process.platform, home, icon: false });
  const before = fs.readFileSync(path.join(app, 'launcher.json'), 'utf8');
  const next = path.join(app, 'versions', '1.2.4');
  fs.mkdirSync(next);
  await setup({ appHome: app, versionDir: next, platform: process.platform, home, icon: false });
  assert.equal(fs.readFileSync(path.join(app, 'launcher.json'), 'utf8'), before);
  assert.equal(fs.realpathSync(path.join(app, 'current')), fs.realpathSync(next));
  assert.equal(fs.existsSync(path.join(home, 'Applications')) || fs.existsSync(path.join(home, '.local')), false);
});

test('setup stops a running Mera News and waits for it to exit', async () => {
  const { home, app, versionDir } = homes();
  const child = spawn(
    process.execPath,
    [
      '-e',
      `const s = require('node:http').createServer((req, res) => {
        if (req.method !== 'POST' || req.url !== '/stop' || req.headers.authorization !== 'Bearer tok') { res.statusCode = 401; return res.end(); }
        res.setHeader('content-type', 'application/json');
        res.end('{"stopping":true}');
        setTimeout(() => process.exit(0), 300);
      });
      s.listen(0, '127.0.0.1', () => console.log(s.address().port));`,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const port = await new Promise<number>((resolve) => child.stdout!.once('data', (d) => resolve(Number(String(d).trim()))));
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, 'run.json'), JSON.stringify({ pid: child.pid, version: '1.2.2', controlPort: port, token: 'tok', storePid: null }));
  const exited = new Promise<number | null>((r) => child.once('exit', r));
  await setup({ appHome: app, versionDir, platform: process.platform, home, icon: false });
  assert.equal(await Promise.race([exited, new Promise((r) => setTimeout(() => r('still running'), 50))]), 0);
});

test('the launcher runs again on exit 75 and puts the previous version back when a trial fails', { skip: !posix }, async () => {
  const { home, app } = homes();
  const stub = (v: string, body: string) => {
    const bin = path.join(app, 'versions', v, 'node', 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'node'), `#!/bin/sh\necho "${v} $2" >> "$LOG"\n${body}\n`, { mode: 0o755 });
  };
  // Version 1 asks to run again once, then ends well; version 2 always fails.
  stub('1', 'n=$(cat "$COUNT" 2>/dev/null || echo 0); echo $((n + 1)) > "$COUNT"; [ "$n" -eq 0 ] && exit 75; exit 0');
  stub('2', 'exit 3');
  await setup({ appHome: app, versionDir: path.join(app, 'versions', '2'), platform: process.platform, home, icon: false });
  fs.writeFileSync(path.join(app, 'previous'), '1\n');
  fs.writeFileSync(path.join(app, 'pending-update'), '2\n');
  const log = path.join(app, 'log');
  const env = { ...process.env, LOG: log, COUNT: path.join(app, 'count') };

  await run(path.join(app, 'mera-news'), ['run'], { env });
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['2 run', '1 run', '1 run']);
  assert.equal(fs.readlinkSync(path.join(app, 'current')), path.join(app, 'versions', '1'));
  assert.equal(fs.existsSync(path.join(app, 'pending-update')), false);

  // With no update on trial a failure is the launcher's exit code.
  fs.rmSync(log);
  await setup({ appHome: app, versionDir: path.join(app, 'versions', '2'), platform: process.platform, home, icon: false });
  await assert.rejects(run(path.join(app, 'mera-news'), ['status'], { env }), (e: { code: number }) => e.code === 3);
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['2 status']);
});

const mac = process.platform === 'darwin';

test('with desktopIcon the Desktop gets a link to the app, and removeIcon takes it away', { skip: !mac }, async () => {
  const { home, app, versionDir } = homes();
  const desktop = path.join(home, 'Desktop');
  fs.mkdirSync(desktop);
  const options = { appHome: app, versionDir, platform: process.platform, home, icon: true };

  await setup(options);
  assert.deepEqual(fs.readdirSync(desktop), [], 'nobody asked for a Desktop icon');

  await setup({ ...options, desktopIcon: true });
  await setup({ ...options, desktopIcon: true }); // again, with the link already there
  assert.equal(fs.readlinkSync(path.join(desktop, 'Mera News')), path.join(home, 'Applications', 'Mera News.app'));

  removeIcon({ appHome: app, platform: process.platform, home });
  assert.deepEqual(fs.readdirSync(desktop), []);
  assert.equal(fs.existsSync(path.join(home, 'Applications', 'Mera News.app')), false);
});

test("the person's own Desktop item of that name survives setup and removeIcon", { skip: !mac }, async () => {
  const own: [string, (at: string) => void, (at: string) => unknown][] = [
    ['file', (at) => fs.writeFileSync(at, 'mine'), (at) => fs.readFileSync(at, 'utf8')],
    ['folder', (at) => (fs.mkdirSync(at), fs.writeFileSync(path.join(at, 'note'), 'mine')), (at) => fs.readdirSync(at)],
    ['link', (at) => fs.symlinkSync('/somewhere/else', at), (at) => fs.readlinkSync(at)],
  ];
  for (const [kind, make, read] of own) {
    const { home, app, versionDir } = homes();
    const item = path.join(home, 'Desktop', 'Mera News');
    fs.mkdirSync(path.dirname(item));
    make(item);
    const before = read(item);
    await setup({ appHome: app, versionDir, platform: process.platform, home, icon: true, desktopIcon: true });
    assert.deepEqual(read(item), before, `${kind} after setup`);
    removeIcon({ appHome: app, platform: process.platform, home });
    assert.deepEqual(read(item), before, `${kind} after removeIcon`);
  }
});

test('a missing Desktop folder does not fail setup', { skip: !mac }, async () => {
  const { home, app, versionDir } = homes();
  await setup({ appHome: app, versionDir, platform: process.platform, home, icon: true, desktopIcon: true });
  assert.ok(fs.existsSync(path.join(home, 'Applications', 'Mera News.app')));
  assert.equal(fs.existsSync(path.join(home, 'Desktop')), false);
  removeIcon({ appHome: app, platform: process.platform, home });
});

test('the macOS app with its launcher gone exits 0, and shows an alert only when a person opened it', { skip: !mac }, async () => {
  const { home, app, versionDir } = homes();
  await setup({ appHome: app, versionDir, platform: process.platform, home, icon: true });
  fs.rmSync(path.join(app, 'mera-news'));

  // A stand-in osascript: no window opens in a test.
  const bin = path.join(path.dirname(home), 'bin');
  const log = path.join(bin, 'osascript.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'osascript'), `#!/bin/sh\nprintf '%s\\n' "$@" >> '${log}'\n`, { mode: 0o755 });
  const exe = path.join(home, 'Applications', 'Mera News.app', 'Contents', 'MacOS', 'Mera News');
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };

  // run() rejects on any exit code but 0. With an argument it is launchd asking, which must not get a window.
  await run(exe, ['run'], { env });
  assert.equal(fs.existsSync(log), false);
  await run(exe, [], { env });
  assert.equal(
    fs.readFileSync(log, 'utf8'),
    '-e\ndisplay alert "Mera News cannot find its folder" message "Put the Mera News folder back where it was, or run the install command again."\n',
  );
});

// Needs the built bundle: `setup` is what the install command runs from the new version's folder.
const dist = path.resolve(__dirname, '../dist');
test('setup over an install that uses its own sources gets the new server first, and a failure leaves the old version running', { skip: !posix, timeout: 90_000 }, async () => {
  assert.ok(fs.existsSync(path.join(dist, 'server.cjs')), 'run npm run build first');
  const { home, app, versionDir } = homes();
  const podHome = path.join(home, 'pod');
  await setup({ appHome: app, versionDir, platform: process.platform, home, icon: false });
  const { storePort } = JSON.parse(fs.readFileSync(path.join(app, 'launcher.json'), 'utf8'));
  fs.mkdirSync(podHome);
  fs.writeFileSync(path.join(podHome, 'pod.json'), JSON.stringify({ dataServer: { url: `http://127.0.0.1:${storePort}` } }));

  const next = path.join(app, 'versions', '2.0.0');
  fs.mkdirSync(path.join(next, 'server'), { recursive: true });
  fs.copyFileSync(path.join(dist, 'server.cjs'), path.join(next, 'server', 'server.cjs'));
  const id = 'aaaaaaaaaaaa';
  fs.writeFileSync(path.join(next, 'news-server.json'), JSON.stringify({ id, bytes: 1000, unpackedBytes: 1000, modelBytes: 1 }));

  const asset = path.join(home, 'asset');
  fs.mkdirSync(path.join(asset, 'local', 'dist'), { recursive: true });
  fs.writeFileSync(path.join(asset, 'local', 'dist', 'cli.mjs'), '');
  fs.writeFileSync(path.join(asset, 'VERSION'), `${id}\n`);
  const releases = await startReleases();
  releases.add('2.0.0', newsServerAsset(id, process.platform), pack(asset));

  // The running Mera News, which exits when asked to stop.
  const running = spawn(
    process.execPath,
    [
      '-e',
      `const s = require('node:http').createServer((req, res) => { res.end('{"stopping":true}'); setTimeout(() => process.exit(0), 100); });
      s.listen(0, '127.0.0.1', () => console.log(s.address().port));`,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const port = await new Promise<number>((resolve) => running.stdout!.once('data', (d) => resolve(Number(String(d).trim()))));
  fs.writeFileSync(path.join(app, 'run.json'), JSON.stringify({ pid: running.pid, version: '1.2.3', controlPort: port, token: 'tok', storePid: null }));

  const env = { ...process.env, HOME: home, MERA_NEWS_APP_HOME: app, MERA_POD_HOME: podHome, MERA_NEWS_RELEASES_URL: releases.base };
  const install = () => run(process.execPath, [path.join(next, 'server', 'server.cjs'), 'setup', '--no-open', '--no-icon', '--terminal'], { env });
  try {
    releases.fault(newsServerAsset(id, process.platform), 'refused');
    await assert.rejects(install(), (e: { code: number; stderr: string }) => {
      assert.match(e.stderr, /The news server could not be downloaded from GitHub\. Try again in an hour\./);
      return e.code === 1;
    });
    assert.equal(fs.realpathSync(path.join(app, 'current')), versionDir);
    assert.equal(running.exitCode, null, 'the old version was not stopped');

    releases.fault(newsServerAsset(id, process.platform), null);
    const { stdout } = await install();
    assert.match(stdout, /Downloading the news server, which your own sources need\./);
    assert.equal(fs.realpathSync(path.join(app, 'current')), next);
    assert.ok(fs.existsSync(path.join(app, 'news-server', id, 'local', 'dist', 'cli.mjs')));
  } finally {
    running.kill();
    await releases.close();
  }
});

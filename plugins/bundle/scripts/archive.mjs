#!/usr/bin/env node
// Packs the one-command install for one computer, after `npm run build` in plugins/:
//   node scripts/archive.mjs --platform <darwin-arm64|darwin-x64|linux-x64|win-x64> --store <data server git checkout>
// writes two files (.zip for win-x64, only the first on darwin-x64, which has no news server):
//   dist/mera-news-<v>-<platform>.tar.gz     node/ (the pinned Node.js), server/ (the bundle), the
//     icons, news-server.json and publications.json, VERSION, LICENSE, LICENSE-EXCEPTIONS.md and THIRD-PARTY-NOTICES;
//   dist/news-server-<id>-<platform>.tar.gz  only the news server with its native modules, run with
//     `node local/dist/cli.mjs`; the launcher downloads it when asked. <id> is the first 12 characters
//     of the checkout's commit. Its native modules come from npm on this computer, so it is built on its own platform.
//
//   node scripts/archive.mjs smoke --platform <platform>
// installs that archive into a temporary home through install.sh (install.ps1 on Windows) and a
// loopback release server, runs the news server alone, starts the install against a fake data server,
// downloads the news server, updates it, rolls back a broken update and stops it. CI runs it on each
// platform.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { FEED_LIST, FEED_LIST_NOTICE, publications } from './publications.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = path.resolve(here, '..');
const repo = path.resolve(pkg, '../..');
const dist = path.join(pkg, 'dist');
const win = process.platform === 'win32';

const PLATFORMS = {
  'darwin-arm64': { os: 'darwin', arch: 'arm64', store: true },
  'darwin-x64': { os: 'darwin', arch: 'x64', store: false }, // onnxruntime-node ships no darwin/x64 binary
  'linux-x64': { os: 'linux', arch: 'x64', store: true },
  'win-x64': { os: 'win32', arch: 'x64', store: true },
};

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const platform = opt('--platform');
const target = PLATFORMS[platform];
if (!target) throw new Error(`Pass --platform with one of ${Object.keys(PLATFORMS).join(', ')}.`);
const { version } = JSON.parse(fs.readFileSync(path.join(pkg, 'manifest.json'), 'utf8'));
const ext = platform === 'win-x64' ? 'zip' : 'tar.gz';
const archiveName = (v) => `mera-news-${v}-${platform}.${ext}`;
const newsServerName = (id) => `news-server-${id}-${platform}.${ext}`;
// Windows' own tar (bsdtar) reads a .zip; Git's tar, often earlier on PATH there, does not.
const tar = win ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

function sh(command, argv, cwd, env = process.env) {
  // npm is a .cmd on Windows, which Node starts only through a shell; every argument here is a plain flag.
  execFileSync(command, argv, { cwd, env, stdio: 'inherit', shell: win && command === 'npm' });
}

function unpack(archive, into) {
  fs.mkdirSync(into, { recursive: true });
  execFileSync(tar, [archive.endsWith('.zip') ? '-xf' : '-xzf', archive, '-C', into]);
}

/** Packs every entry of dir at the archive's root, as install.sh, install.ps1 and the updater unpack it. */
function pack(dir, out) {
  fs.rmSync(out, { force: true });
  if (out.endsWith('.zip')) {
    const script = "$ErrorActionPreference = 'Stop'; Compress-Archive -Path (Join-Path $env:PACK_DIR '*') -DestinationPath $env:PACK_OUT -CompressionLevel Optimal";
    execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'inherit', env: { ...process.env, PACK_DIR: dir, PACK_OUT: out } });
  } else {
    // COPYFILE_DISABLE: no macOS ._ metadata files in the archive.
    execFileSync('tar', ['-czf', out, '-C', dir, ...fs.readdirSync(dir).sort()], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
  }
}

async function download(url, file) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`${url} answered ${res.status}.`);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(file));
}

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const tmpDir = (prefix) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));

/** node/ with bin/node (node.exe on Windows) and LICENSE, from nodejs.org, checked against SHASUMS256.txt. */
async function stageNode(stage, tmp) {
  const v = fs.readFileSync(path.join(pkg, 'node-version'), 'utf8').trim();
  if (!/^24\.\d+\.\d+$/.test(v)) throw new Error(`plugins/bundle/node-version must name a Node.js 24 release, not ${v}.`);
  const base = `node-v${v}-${platform}`;
  const file = `${base}.${platform === 'win-x64' ? 'zip' : 'tar.gz'}`;
  const url = `https://nodejs.org/dist/v${v}`;
  await download(`${url}/SHASUMS256.txt`, path.join(tmp, 'SHASUMS256.txt'));
  await download(`${url}/${file}`, path.join(tmp, file));
  const want = fs
    .readFileSync(path.join(tmp, 'SHASUMS256.txt'), 'utf8')
    .split('\n')
    .map((l) => l.trim().split(/\s+/))
    .find(([, name]) => name === file)?.[0];
  if (!want || want !== sha256(path.join(tmp, file))) throw new Error(`${file} does not match nodejs.org's SHASUMS256.txt.`);
  unpack(path.join(tmp, file), path.join(tmp, 'node'));
  const from = path.join(tmp, 'node', base);
  const exe = platform === 'win-x64' ? 'node.exe' : path.join('bin', 'node');
  fs.mkdirSync(path.dirname(path.join(stage, 'node', exe)), { recursive: true });
  fs.copyFileSync(path.join(from, exe), path.join(stage, 'node', exe));
  fs.chmodSync(path.join(stage, 'node', exe), 0o755);
  fs.copyFileSync(path.join(from, 'LICENSE'), path.join(stage, 'node', 'LICENSE'));
  return { v, license: fs.readFileSync(path.join(from, 'LICENSE'), 'utf8').trim() };
}

/** The licence text of one installed package: its licence file, else its declared licence and README. */
function notice(dir) {
  const { name, version: v, license } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const text = (re) => {
    const file = fs.readdirSync(dir).find((f) => re.test(f));
    return file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : undefined;
  };
  const licence = text(/^(licen[cs]e|copying)(\.|$)/i);
  // A prebuilt library with no licence file (libvips, LGPL-3.0) lists its parts' licences in its README.
  const parts = licence ? [licence, text(/^notice(\.|$)/i)] : [`Licence: ${license ?? 'see the package'}`, text(/^readme(\.|$)/i)];
  return `${name}${v ? ` ${v}` : ''}\n\n${parts.filter(Boolean).join('\n\n')}\n`;
}

/** The news server alone, in the layout its own code expects (its starter feed list is found from dist/). */
function stageStore(dir, store) {
  const local = path.join(store, 'local');
  const env = { ...process.env, ONNXRUNTIME_NODE_INSTALL: 'skip' };
  delete env.NODE_OPTIONS;
  // The store's prepare script builds dist/cli.mjs.
  sh('npm', ['ci'], local, env);
  const to = path.join(dir, 'local');
  fs.mkdirSync(path.join(to, 'dist'), { recursive: true });
  fs.copyFileSync(path.join(local, 'dist', 'cli.mjs'), path.join(to, 'dist', 'cli.mjs'));
  for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(local, f), path.join(to, f));
  // Scripts off: prepare needs the build tools, and onnxruntime-node's postinstall fetches GPU libraries.
  sh('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], to, env);
  fs.mkdirSync(path.dirname(path.join(dir, FEED_LIST)), { recursive: true });
  fs.copyFileSync(path.join(store, FEED_LIST), path.join(dir, FEED_LIST));
  // The store's own licence texts travel with it. A revision before the relicensing has no exceptions file.
  for (const f of ['LICENSE', 'LICENSE-EXCEPTIONS.md']) {
    if (fs.existsSync(path.join(store, f))) fs.copyFileSync(path.join(store, f), path.join(dir, f));
  }

  // onnxruntime-node carries every platform's binary: keep this one's.
  const ort = path.join(to, 'node_modules', 'onnxruntime-node', 'bin');
  for (const napi of fs.readdirSync(ort)) {
    for (const o of fs.readdirSync(path.join(ort, napi))) {
      if (o !== target.os) fs.rmSync(path.join(ort, napi, o), { recursive: true, force: true });
      else for (const a of fs.readdirSync(path.join(ort, napi, o))) if (a !== target.arch) fs.rmSync(path.join(ort, napi, o, a), { recursive: true, force: true });
    }
  }
  if (!fs.readdirSync(ort).some((napi) => fs.existsSync(path.join(ort, napi, target.os, target.arch)))) throw new Error(`onnxruntime-node has no binary for ${platform}.`);

  // Every installed package, sharp and libvips included: transformers imports sharp at load.
  const installed = Object.keys(JSON.parse(fs.readFileSync(path.join(to, 'node_modules', '.package-lock.json'), 'utf8')).packages)
    .filter((k) => k.startsWith('node_modules/') && fs.existsSync(path.join(to, k, 'package.json')))
    .sort();
  return installed.map((k) => notice(path.join(to, k)));
}

/** Files and their bytes under dir. */
function measure(dir) {
  const sizes = fs.readdirSync(dir, { recursive: true }).map((f) => fs.lstatSync(path.join(dir, f))).filter((s) => s.isFile());
  return { files: sizes.length, bytes: sizes.reduce((n, s) => n + s.size, 0) };
}

/** Packs dir as dist/<name> and says both sizes. */
function release(dir, name) {
  const out = path.join(dist, name);
  pack(dir, out);
  const { files, bytes } = measure(dir);
  const packed = fs.statSync(out).size;
  console.log(`${path.relative(repo, out)} ${(packed / 1e6).toFixed(1)} MB (${packed} bytes), unpacked ${(bytes / 1e6).toFixed(1)} MB (${bytes} bytes in ${files} files)`);
  return { packed, unpacked: bytes };
}

/** Packs the news server asset and returns what news-server.json says of it. */
function buildNewsServer(tmp, store) {
  const id = execFileSync('git', ['-C', store, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).slice(0, 12);
  const dir = path.join(tmp, 'news-server');
  const notices = stageStore(dir, store);
  fs.writeFileSync(path.join(dir, 'VERSION'), `${id}\n`);
  fs.writeFileSync(path.join(dir, 'THIRD-PARTY-NOTICES'), `Packages included in the news server (local/node_modules), with their licences.\n\n${notices.join('\n----\n\n')}`);
  const { packed, unpacked } = release(dir, newsServerName(id));
  // The search model the launcher sets for a new news server, which fetches it on its first start.
  const models = fs.readFileSync(path.join(store, 'local', 'src', 'embed', 'models.ts'), 'utf8');
  const modelBytes = Number(/'e5-small':[^}]*downloadBytes: (\d+)/.exec(models)?.[1]);
  if (!modelBytes) throw new Error("The news server's src/embed/models.ts gives no size for e5-small.");
  return { id, bytes: packed, unpackedBytes: unpacked, modelBytes };
}

async function build() {
  const store = opt('--store');
  if (target.store) {
    // Its commit names the news server, and git would answer with this repository's for a plain folder inside it.
    if (!store || !fs.existsSync(path.join(store, '.git'))) throw new Error('Pass --store with a mera-news-data-server git checkout.');
    const host = `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`;
    if (host !== platform) throw new Error(`The ${platform} archive carries native modules for its own platform: build it on ${platform}, not ${host}.`);
  }
  for (const f of ['server.cjs', 'mcp-plugin.cjs', 'web-plugin.cjs', 'THIRD-PARTY-NOTICES.txt', 'web/index.html']) {
    if (!fs.existsSync(path.join(dist, f))) throw new Error(`dist/${f} is missing: run npm run build in plugins/ first.`);
  }
  const tmp = tmpDir('mera-news-archive-');
  const stage = path.join(tmp, 'stage');
  try {
    fs.mkdirSync(path.join(stage, 'server'), { recursive: true });
    const node = await stageNode(stage, tmp);
    if (target.store) {
      const need = buildNewsServer(tmp, path.resolve(store));
      fs.writeFileSync(path.join(stage, 'news-server.json'), `${JSON.stringify(need)}\n`);
      const rows = publications(JSON.parse(fs.readFileSync(path.join(store, FEED_LIST), 'utf8')));
      fs.writeFileSync(path.join(stage, 'publications.json'), JSON.stringify({ id: need.id, rows }));
    }
    for (const f of ['server.cjs', 'mcp-plugin.cjs', 'web-plugin.cjs']) fs.copyFileSync(path.join(dist, f), path.join(stage, 'server', f));
    fs.cpSync(path.join(dist, 'web'), path.join(stage, 'server', 'web'), { recursive: true });
    for (const f of ['icon.png', 'icon.ico']) fs.copyFileSync(path.join(pkg, 'assets', f), path.join(stage, f));
    fs.writeFileSync(path.join(stage, 'VERSION'), `${version}\n`);
    for (const f of ['LICENSE', 'LICENSE-EXCEPTIONS.md']) fs.copyFileSync(path.join(repo, f), path.join(stage, f));
    const sections = [fs.readFileSync(path.join(dist, 'THIRD-PARTY-NOTICES.txt'), 'utf8').trimEnd()];
    sections.push(`Node.js ${node.v} (node/), with its licence.\n\n${node.license}\n`);
    if (target.store) sections.push(`${FEED_LIST_NOTICE}\n`);
    fs.writeFileSync(path.join(stage, 'THIRD-PARTY-NOTICES'), sections.join('\n\n----\n\n'));
    release(stage, archiveName(version));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ---- smoke

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = promisify(execFile);

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

/** Serves files under root by URL path: release assets and the GitHub API answers the updater reads. */
async function fileServer(root) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    // GitHub answers a renamed repository's old addresses this way.
    if (req.url.startsWith('/renamed/')) return res.writeHead(301, { location: req.url.slice('/renamed'.length) }).end();
    const file = path.join(root, ...decodeURIComponent(new URL(req.url, 'http://x').pathname).split('/').filter((p) => p && p !== '..'));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'content-length': fs.statSync(file).size });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, asked, origin: `http://127.0.0.1:${server.address().port}` };
}

async function smoke() {
  const archive = path.resolve(opt('--archive') ?? path.join(dist, archiveName(version)));
  // A space in every path, as in many Windows user names.
  const root = tmpDir('mera news smoke ');
  const home = path.join(root, 'Jane Doe');
  const env = { ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: path.join(home, 'AppData', 'Local') };
  for (const k of ['NODE_OPTIONS', 'MERA_NEWS_APP_HOME', 'MERA_POD_HOME', 'MERA_POD_DATA_API_KEY', 'MERA_NEWS_DATA_SERVER_URL']) delete env[k];
  const app = win ? path.join(env.LOCALAPPDATA, 'Mera News') : path.join(home, '.mera-news');
  const podHome = path.join(home, '.mera-news-pod');
  const releases = path.join(root, 'releases');
  const files = await fileServer(releases);
  // The updater asks this origin, never GitHub; no browser opens (a missing opener prints the link).
  env.MERA_NEWS_RELEASES_URL = `${files.origin}/renamed/api`;
  env.MERA_NEWS_OPEN_CMD = path.join(root, 'no-browser');

  // A fake data server, the same one the launcher tests use as a store, and a pod.json naming it.
  const dataPort = await freePort();
  const data = spawn(process.execPath, [path.join(pkg, 'test', 'fixtures', 'store-cli.mjs'), 'serve', '--port', String(dataPort)], { stdio: ['ignore', 'inherit', 'pipe', 'ipc'] });
  await new Promise((resolve, reject) => {
    data.once('exit', (code) => reject(new Error(`The fake data server exited with ${code}.`)));
    data.stderr.on('data', (b) => (process.stderr.write(b), /serve_start/.test(String(b)) && resolve()));
  });
  fs.mkdirSync(podHome, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(podHome, 'pod.json'), JSON.stringify({ dataServer: { url: `http://127.0.0.1:${dataPort}` } }), { mode: 0o600 });
  fs.writeFileSync(path.join(podHome, 'secrets.json'), '{}\n', { mode: 0o600 });

  const unpacked = path.join(root, 'unpacked');
  unpack(archive, unpacked);
  const need = target.store ? JSON.parse(fs.readFileSync(path.join(unpacked, 'news-server.json'), 'utf8')) : null;
  const newsServer = need && path.join(path.dirname(archive), newsServerName(need.id));

  const publish = (v, dir) => {
    const to = path.join(releases, 'dl', v);
    fs.mkdirSync(to, { recursive: true });
    const name = archiveName(v);
    if (dir) pack(dir, path.join(to, name));
    else fs.copyFileSync(archive, path.join(to, name));
    const names = [name, ...(newsServer ? [path.basename(newsServer)] : [])];
    if (newsServer) fs.copyFileSync(newsServer, path.join(to, path.basename(newsServer)));
    fs.writeFileSync(path.join(to, 'SHA256SUMS'), names.map((n) => `${sha256(path.join(to, n))}  ${n}\n`).join(''));
    const api = path.join(releases, 'api', 'repos', 'Mera-News', 'mera-news-pod', 'releases');
    const assets = [...names, 'SHA256SUMS'].map((n) => ({ name: n, size: fs.statSync(path.join(to, n)).size, browser_download_url: `${files.origin}/renamed/dl/${v}/${n}` }));
    const release = JSON.stringify({ tag_name: `v${v}`, assets });
    fs.mkdirSync(path.join(api, 'tags'), { recursive: true });
    fs.writeFileSync(path.join(api, 'tags', `v${v}`), release);
    fs.writeFileSync(path.join(api, 'latest'), release);
    return `${files.origin}/renamed/dl/${v}`;
  };

  const current = () => path.join(app, 'current');
  const node = () => path.join(current(), 'node', ...(win ? ['node.exe'] : ['bin', 'node']));
  const cli = async (...argv) => (await run(node(), [path.join(current(), 'server', 'server.cjs'), ...argv], { env, timeout: 180_000 })).stdout;
  const status = async () => JSON.parse(await cli('status', '--json'));
  const until = async (what, test, ms = 180_000) => {
    const end = Date.now() + ms;
    for (;;) {
      if (await test().catch(() => false)) return;
      if (Date.now() > end) throw new Error(`Timed out waiting until ${what}.`);
      await sleep(1000);
    }
  };
  const currentVersion = () => path.basename(fs.realpathSync(current()));
  const ready = async (v) => currentVersion() === v && !fs.existsSync(path.join(app, 'pending-update')) && (await status()).pod === 'ready';
  // A new supervisor process: the fixed launcher started it again.
  const pid = () => JSON.parse(fs.readFileSync(path.join(app, 'run.json'), 'utf8')).pid;
  const offer = (v) => fs.writeFileSync(path.join(app, 'update.json'), JSON.stringify({ current: version, latest: v, failed: null, checkedAt: new Date().toISOString() }));

  try {
    // 1. Install with the release's own install script.
    const base = publish(version);
    const script = path.join(root, win ? 'install.ps1' : 'install.sh');
    fs.writeFileSync(script, fs.readFileSync(path.join(pkg, 'install', path.basename(script)), 'utf8').replace('__MERA_NEWS_VERSION__', version));
    const installEnv = { ...env, MERA_NEWS_RELEASE_BASE: base };
    const [shell, shellArgs] = win ? ['powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script]] : ['sh', [script]];
    console.log((await run(shell, [...shellArgs, '--no-open', '--no-icon'], { env: installEnv, timeout: 900_000 })).stdout.trim());
    if (currentVersion() !== version) throw new Error(`current points at ${currentVersion()}, not ${version}.`);

    // 2. The install holds no news server.
    if (fs.existsSync(path.join(current(), 'store'))) throw new Error('The install archive holds a news server.');
    for (const f of ['news-server.json', 'publications.json']) {
      if (fs.existsSync(path.join(current(), f)) !== target.store) throw new Error(`The archive ${target.store ? 'has no' : 'has a'} ${f}.`);
    }

    // 3. The news server asset runs by itself on a plain Node.js 24, and its native modules load.
    const natives = (cwd) => run(node(), ['--input-type=module', '-e', "await import('onnxruntime-node'); await import('sharp');"], { env, cwd });
    if (newsServer) {
      const alone = path.join(root, 'news server alone');
      unpack(newsServer, alone);
      await natives(path.join(alone, 'local'));
      const port = await freePort();
      const child = spawn(node(), [path.join('local', 'dist', 'cli.mjs'), 'serve', '--home', path.join(root, 'news server home'), '--port', String(port)], {
        cwd: alone,
        env: { ...env, MERA_NEWS_LOCAL_TEST_EMBEDDER: 'fake:768', MERA_NEWS_LOCAL_ALLOW_FAKE: '1' },
        stdio: 'inherit',
      });
      const exited = new Promise((r) => child.once('exit', r));
      try {
        await until('the news server alone answers', async () => child.exitCode === null && (await fetch(`http://127.0.0.1:${port}/health/ready`)).ok, 60_000);
      } finally {
        child.kill();
        await exited;
      }
      console.log('The news server runs by itself.');
    }

    // 4. Start it and wait for the pod.
    console.log((await cli('open')).trim());
    await until('the pod is ready', () => ready(version));
    const s = await status();
    const state = target.store ? 'not_downloaded' : 'unsupported';
    if (s.version !== version || s.ownSources || s.newsServer.state !== state) throw new Error(`Unexpected status ${JSON.stringify(s)}.`);
    console.log(`Mera News ${version} runs.`);

    // 5. The news server is downloaded through the control route, as the website asks for it.
    const control = async (method, route) => {
      const { controlPort, token } = JSON.parse(fs.readFileSync(path.join(app, 'run.json'), 'utf8'));
      const res = await fetch(`http://127.0.0.1:${controlPort}${route}`, { method, headers: { authorization: `Bearer ${token}` } });
      return { status: res.status, body: await res.json() };
    };
    const asked = await control('POST', '/news-server/download');
    if (need) {
      if (asked.status !== 200) throw new Error(`The download was refused: ${JSON.stringify(asked.body)}`);
      let view;
      await until('the news server is downloaded', async () => {
        view = (await control('GET', '/news-server')).body;
        return view.state === 'downloaded' || !!view.error;
      }, 600_000);
      if (view.error) throw new Error(`The download failed: ${JSON.stringify(view.error)}`);
      await natives(path.join(app, 'news-server', need.id, 'local'));
      if (!(await status()).ownSources) throw new Error('The downloaded news server does not count.');
      console.log('The news server is downloaded.');
    } else if (asked.body.code !== 'news_server_unsupported') throw new Error(`Unexpected reply ${JSON.stringify(asked)}`);

    // 6. An update: a release whose VERSION is newer and whose news server is the same one.
    const downloads = () => files.asked.filter((u) => u.includes('/news-server-')).length;
    const before99 = downloads();
    fs.writeFileSync(path.join(unpacked, 'VERSION'), '99.0.0\n');
    publish('99.0.0', unpacked);
    offer('99.0.0');
    let before = pid();
    console.log((await cli('update')).trim());
    await until('the update to 99.0.0 runs', async () => pid() !== before && (await ready('99.0.0')));
    if (downloads() !== before99) throw new Error('The update downloaded the same news server again.');
    console.log('The update to 99.0.0 runs.');

    // 7. A broken update: the fixed launcher puts 99.0.0 back.
    fs.writeFileSync(path.join(unpacked, 'VERSION'), '99.0.1\n');
    fs.writeFileSync(path.join(unpacked, 'server', 'server.cjs'), 'process.exit(3);\n');
    publish('99.0.1', unpacked);
    offer('99.0.1');
    before = pid();
    console.log((await cli('update')).trim());
    await until('99.0.1 was tried and 99.0.0 is back', async () => pid() !== before && fs.existsSync(path.join(app, 'versions', '99.0.1')) && (await ready('99.0.0')));
    console.log('The broken update to 99.0.1 rolled back to 99.0.0.');

    // 8. Stop.
    console.log((await cli('stop')).trim());
    if (fs.existsSync(path.join(app, 'run.json'))) throw new Error('run.json is still there after stop.');
    console.log('Smoke test passed.');
  } catch (e) {
    for (const log of ['launcher.log', 'pod.log', 'store.log']) {
      const f = path.join(app, 'logs', log);
      if (fs.existsSync(f)) console.error(`--- ${log}\n${fs.readFileSync(f, 'utf8').slice(-6000)}`);
    }
    await cli('stop').catch(() => {});
    throw e;
  } finally {
    files.server.close();
    if (data.connected) data.disconnect();
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      // A process of the install still holds a file (Windows): the runner's temp folder goes anyway.
    }
  }
}

await (args[0] === 'smoke' ? smoke() : build());

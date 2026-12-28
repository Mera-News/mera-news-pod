import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const SCRIPT = path.join(__dirname, '..', 'install', 'install.sh');
const VERSION = '9.8.7';
const host = `${process.platform}-${process.arch}`;
const target = ['darwin-arm64', 'darwin-x64', 'linux-x64'].includes(host) ? host : undefined;
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-install-')));

test('install.sh parses as POSIX sh', () => {
  execFileSync('sh', ['-n', SCRIPT]);
});

/** A release folder as CI publishes it: the archive for this computer and SHA256SUMS. */
function fakeRelease(sum?: string): string {
  const root = tmp();
  const src = path.join(root, 'src');
  fs.mkdirSync(path.join(src, 'node', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(src, 'server'));
  fs.symlinkSync(process.execPath, path.join(src, 'node', 'bin', 'node'));
  fs.writeFileSync(
    path.join(src, 'server', 'server.cjs'),
    "require('node:fs').writeFileSync(process.env.RECORD, JSON.stringify({ args: process.argv.slice(2), nodeOptions: process.env.NODE_OPTIONS ?? null }));\n",
  );
  const release = path.join(root, 'release');
  fs.mkdirSync(release);
  const archive = `mera-news-${VERSION}-${target}.tar.gz`;
  execFileSync('tar', ['-czf', path.join(release, archive), '-C', src, '.']);
  const hash = sum ?? createHash('sha256').update(fs.readFileSync(path.join(release, archive))).digest('hex');
  fs.writeFileSync(path.join(release, 'SHA256SUMS'), `${'0'.repeat(64)}  mera-news-${VERSION}-other.tar.gz\n${hash}  ${archive}\n`);
  return release;
}

/** Runs a stamped copy of install.sh against a loopback server; asserts happen after the server closes. */
async function install(release: string, stamp = VERSION) {
  const server = http.createServer((req, res) => {
    const file = path.join(release, path.basename(req.url ?? ''));
    if (!fs.existsSync(file)) {
      res.statusCode = 404;
      return res.end();
    }
    res.end(fs.readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const root = tmp();
  const script = path.join(root, 'install.sh');
  fs.writeFileSync(script, fs.readFileSync(SCRIPT, 'utf8').replace('__MERA_NEWS_VERSION__', stamp));
  const app = path.join(root, 'app home');
  const record = path.join(root, 'record.json');
  const env = {
    ...process.env,
    HOME: path.join(root, 'home'),
    MERA_NEWS_APP_HOME: app,
    MERA_NEWS_RELEASE_BASE: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    RECORD: record,
    NODE_OPTIONS: '--max-old-space-size=200',
  };
  // Async: a blocking call would starve the server in this same process.
  const result = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) =>
    execFile('sh', [script, '--no-open'], { env }, (err, stdout, stderr) => resolve({ code: err ? Number(err.code) : 0, stdout, stderr })),
  );
  await new Promise((r) => server.close(r));
  return { ...result, app, record };
}

test('install.sh downloads, checks, unpacks and runs setup with plain Node', { skip: !target }, async () => {
  const r = await install(fakeRelease());
  assert.equal(r.code, 0, r.stderr);
  const dir = path.join(r.app, 'versions', VERSION);
  assert.ok(fs.existsSync(path.join(dir, 'server', 'server.cjs')));
  assert.equal(fs.existsSync(`${dir}.partial`), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(r.record, 'utf8')), { args: ['setup', '--no-open'], nodeOptions: '' });
  assert.match(r.stdout, new RegExp(`Mera News ${VERSION.replace(/\./g, '\\.')} is installed in `));
});

test('install.sh refuses a download that does not match SHA256SUMS, and an unstamped copy', { skip: !target }, async () => {
  const bad = await install(fakeRelease('f'.repeat(64)));
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /does not match its checksum/);
  assert.match(bad.stderr, /Run the install command again/);
  assert.equal(fs.existsSync(path.join(bad.app, 'versions', VERSION)), false);
  assert.equal(fs.existsSync(bad.record), false);

  const unstamped = await install(fakeRelease(), '__MERA_NEWS_VERSION__');
  assert.equal(unstamped.code, 1);
  assert.match(unstamped.stderr, /names no version/);
  assert.equal(fs.existsSync(unstamped.record), false);
});

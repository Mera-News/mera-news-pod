import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';

const SCRIPT = path.join(__dirname, '..', 'install', 'install.sh');
const VERSION = '9.8.7';
const host = `${process.platform}-${process.arch}`;
const target = ['darwin-arm64', 'darwin-x64', 'linux-x64'].includes(host) ? host : undefined;
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-install-')));
const shells = ['sh', ...(spawnSync('dash', ['-c', ':']).status === 0 ? ['dash'] : [])];

test('install.sh parses as POSIX sh', () => {
  execFileSync('sh', ['-n', SCRIPT]);
});

/** A release folder as CI publishes it: the archive for one target and SHA256SUMS. */
function fakeRelease(sum?: string, forTarget = target): string {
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
  const archive = `mera-news-${VERSION}-${forTarget}.tar.gz`;
  execFileSync('tar', ['-czf', path.join(release, archive), '-C', src, '.']);
  const hash = sum ?? createHash('sha256').update(fs.readFileSync(path.join(release, archive))).digest('hex');
  fs.writeFileSync(path.join(release, 'SHA256SUMS'), `${'0'.repeat(64)}  mera-news-${VERSION}-other.tar.gz\n${hash}  ${archive}\n`);
  return release;
}

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

// Async: a blocking call would starve the server in this same process.
function exec(command: string, args: string[], options: { env: NodeJS.ProcessEnv; cwd?: string }, stdin = ''): Promise<Run> {
  return new Promise((resolve) => {
    const child = execFile(command, args, { ...options, timeout: 30_000 }, (err, stdout, stderr) =>
      resolve({ code: err ? Number(err.code) : 0, stdout, stderr }),
    );
    // A script that refuses early exits before it has read everything.
    child.stdin?.on('error', () => undefined).end(stdin);
  });
}

/** Writes a stamped copy of install.sh and serves the release on loopback while `run` goes. */
async function serving<T>(release: string, stamp: string, run: (at: { root: string; script: string; env: NodeJS.ProcessEnv }) => Promise<T>): Promise<T> {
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
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: path.join(root, 'home'),
    MERA_NEWS_RELEASE_BASE: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    RECORD: path.join(root, 'record.json'),
    NODE_OPTIONS: '--max-old-space-size=200',
  };
  delete env.MERA_NEWS_APP_HOME;
  delete env.MERA_POD_HOME;
  try {
    return await run({ root, script, env });
  } finally {
    await new Promise((r) => server.close(r));
  }
}

/** Runs install.sh with an app home of its own. */
function install(release: string, stamp = VERSION) {
  return serving(release, stamp, async ({ root, script, env }) => {
    const app = path.join(root, 'app home');
    const result = await exec('sh', [script, '--no-open'], { env: { ...env, MERA_NEWS_APP_HOME: app } });
    return { ...result, app, record: path.join(root, 'record.json') };
  });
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

const releases = new Map<string, string>();

interface Piped {
  os?: 'Darwin' | 'Linux';
  /** Folders, files and links to make first, under the test's root; HOME is `home`. */
  dirs?: string[];
  files?: string[];
  links?: [link: string, to: string][];
  args?: string[];
  env?: Record<string, string>;
}

interface Ran {
  code: number | null;
  output: string;
  at: (p: string) => string;
  args: string[] | undefined;
}

/**
 * `curl ... | sh`: install.sh is the shell's standard input, on stand-ins for uname and ln.
 * `then` runs it again in the same home.
 */
function piped(shell: string, o: Piped, then?: (first: Ran, run: (next: Piped) => Promise<Ran>) => Promise<void>): Promise<Ran> {
  const system = o.os ?? 'Darwin';
  const forTarget = system === 'Darwin' ? 'darwin-arm64' : 'linux-x64';
  const release = releases.get(forTarget) ?? fakeRelease(undefined, forTarget);
  releases.set(forTarget, release);
  return serving(release, VERSION, async ({ root, script, env }) => {
    const at = (p: string) => path.resolve(root, p);
    for (const d of ['home', 'bin', ...(o.dirs ?? [])]) fs.mkdirSync(at(d), { recursive: true });
    for (const f of o.files ?? []) {
      fs.mkdirSync(path.dirname(at(f)), { recursive: true });
      fs.writeFileSync(at(f), '');
    }
    for (const [link, to] of o.links ?? []) fs.symlinkSync(at(to), at(link));
    const standIn = (name: string, body: string) => fs.writeFileSync(at(`bin/${name}`), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    standIn('uname', 'case "$1" in -s) echo "$FAKE_OS" ;; -m) echo "$FAKE_ARCH" ;; esac');
    standIn('ln', 'case "${LN_FAIL:+$3}" in */.mera-news-pod) exit 1 ;; esac\nexec /bin/ln "$@"');

    const run = async (p: Piped): Promise<Ran> => {
      fs.rmSync(at('record.json'), { force: true });
      const options = {
        cwd: at('home'),
        env: {
          ...env,
          PATH: `${at('bin')}${path.delimiter}${process.env.PATH}`,
          FAKE_OS: system,
          FAKE_ARCH: system === 'Darwin' ? 'arm64' : 'x86_64',
          ...p.env,
        },
      };
      // A shared umask, so a folder that is for this person only was made so on purpose.
      const command = ['sh', '-c', 'umask 002; exec "$0" "$@"', shell, '-s', '--', ...(p.args ?? [])];
      const r = await exec(command[0]!, command.slice(1), options, fs.readFileSync(script, 'utf8'));
      const recorded = fs.existsSync(at('record.json')) ? (JSON.parse(fs.readFileSync(at('record.json'), 'utf8')) as { args: string[] }) : undefined;
      return { code: r.code, output: r.stdout + r.stderr, at, args: recorded?.args };
    };
    const first = await run(o);
    await then?.(first, run);
    return first;
  });
}

/** The two usual paths lead into ~/Mera News, which is for this person only and holds the version. */
function assertSaved(r: Ran, args: string[] = []) {
  const place = r.at('home/Mera News');
  assert.equal(r.code, 0, r.output);
  assert.equal(fs.readlinkSync(r.at('home/.mera-news')), place);
  assert.equal(fs.readlinkSync(r.at('home/.mera-news-pod')), path.join(place, 'my-data'));
  for (const d of [place, path.join(place, 'my-data')]) assert.equal(fs.statSync(d).mode & 0o777, 0o700, d);
  assert.ok(fs.existsSync(path.join(place, 'versions', VERSION, 'server', 'server.cjs')));
  assert.deepEqual(r.args, ['setup', ...args, '--desktop-icon']);
  assert.ok(r.output.includes(`is installed in ${place}`), r.output);
}

const first: (Piped & { name: string })[] = [
  { name: 'on macOS' },
  { name: 'on Linux', os: 'Linux' },
  { name: 'with arguments, which reach setup', args: ['--no-open', '--no-icon'] },
  // macOS keeps ._ files beside the real ones on some drives.
  { name: 'over an install that did not finish', files: ['home/Mera News/versions/x', 'home/Mera News/._versions'] },
];

const hidden: (Piped & { name: string })[] = [
  { name: 'an existing ~/.mera-news', dirs: ['home/.mera-news'] },
  { name: 'an existing ~/.mera-news-pod', dirs: ['home/.mera-news-pod'] },
  { name: 'MERA_POD_HOME', env: { MERA_POD_HOME: '/nowhere' } },
];

/** A first try that fails; `leaves` is what it keeps in the folder. */
const retried: { name: string; env: Record<string, string>; says: RegExp; leaves: string[] }[] = [
  { name: 'a failed download', env: { MERA_NEWS_RELEASE_BASE: 'http://127.0.0.1:1' }, says: /the download of \S+ failed\./, leaves: [] },
  { name: 'links that cannot be made', env: { LN_FAIL: '1' }, says: /the links to .* could not be made/, leaves: ['versions'] },
];

/** An install that went into a folder chosen in 0.4.24 or 0.4.25. */
const linked: Piped = {
  dirs: ['home/usb/Mera News/my-data'],
  links: [
    ['home/.mera-news', 'home/usb/Mera News'],
    ['home/.mera-news-pod', 'home/usb/Mera News/my-data'],
  ],
};

// Every case has its own home and release server.
describe('curl | sh', { concurrency: 8 }, () => {
  for (const shell of shells) {
    for (const c of first) {
      test(`${shell}: a first install ${c.name} goes in ~/Mera News`, { skip: !target }, async () => {
        assertSaved(await piped(shell, c), c.args);
      });
    }

    test(`${shell}: a Mera News folder with files in it is left alone`, { skip: !target }, async () => {
      const r = await piped(shell, { files: ['home/Mera News/kept'] });
      assert.equal(r.code, 1, r.output);
      assert.match(r.output, /home\/Mera News already has files in it\.\nMove or rename that folder/);
      assert.deepEqual(fs.readdirSync(r.at('home/Mera News')), ['kept']);
      assert.equal(fs.existsSync(r.at('home/.mera-news')), false);
    });

    for (const c of hidden) {
      test(`${shell}: ${c.name} keeps the usual folders`, { skip: !target }, async () => {
        const r = await piped(shell, c);
        assert.equal(r.code, 0, r.output);
        assert.deepEqual(r.args, ['setup']);
        assert.equal(fs.lstatSync(r.at('home/.mera-news')).isDirectory(), true);
        assert.equal(fs.existsSync(r.at('home/Mera News')), false);
      });
    }

    for (const c of retried) {
      test(`${shell}: after ${c.name}, the next run takes the same folder`, { skip: !target }, async () => {
        await piped(shell, { env: c.env }, async (first, run) => {
          assert.equal(first.code, 1, first.output);
          assert.match(first.output, c.says);
          assert.equal(first.args, undefined);
          for (const link of ['home/.mera-news', 'home/.mera-news-pod']) assert.equal(fs.lstatSync(first.at(link), { throwIfNoEntry: false }), undefined, link);
          assert.deepEqual(fs.readdirSync(first.at('home/Mera News')), c.leaves);
          assertSaved(await run({}));
        });
      });
    }

    test(`${shell}: installed again through the links, the icon comes back only when the launcher is gone`, { skip: !target }, async () => {
      await piped(shell, linked, async (gone, run) => {
        assert.equal(gone.code, 0, gone.output);
        assert.deepEqual(gone.args, ['setup', '--desktop-icon']);
        fs.writeFileSync(gone.at('home/.mera-news/mera-news'), '');
        assert.deepEqual((await run(linked)).args, ['setup']);
      });
    });

    test(`${shell}: a link whose folder is gone stops the install and names the folder`, { skip: !target }, async () => {
      for (const [link, was, remove] of [
        ['home/.mera-news', 'it was saved in', ['home/.mera-news', 'home/.mera-news-pod']],
        ['home/.mera-news-pod', 'your data was in', ['home/.mera-news-pod']],
      ] as const) {
        const r = await piped(shell, { links: [[link, 'gone/Mera News']] });
        assert.equal(r.code, 1, r.output);
        assert.ok(r.output.includes(`${was} ${r.at('gone/Mera News')}, and that folder is gone.`), r.output);
        assert.ok(r.output.trimEnd().endsWith(`rm ${remove.map((f) => `'${r.at(f)}'`).join(' ')}`), r.output);
        assert.equal(r.args, undefined);
      }
    });
  }
});

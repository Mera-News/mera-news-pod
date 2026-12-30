import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

const SCRIPT = path.join(__dirname, '..', 'install', 'install.sh');
const VERSION = '9.8.7';
const host = `${process.platform}-${process.arch}`;
const target = ['darwin-arm64', 'darwin-x64', 'linux-x64'].includes(host) ? host : undefined;
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-install-')));
const PTY = path.join(__dirname, 'fixtures', 'pty.py');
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
  delete env.CI; // The installer asks nothing under CI, and these tests run there.
  try {
    return await run({ root, script, env });
  } finally {
    await new Promise((r) => server.close(r));
  }
}

/** Runs install.sh with an app home of its own, so it asks nothing. */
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
/** A temporary folder outside the test HOME, which the installer refuses. */
const outside = tmp();
after(() => fs.rmSync(outside, { recursive: true, force: true }));
const RETURN = '\r';
const UP = '\x1b[A';
const DOWN = '\x1b[B';
/** `wait` null: typed before the script starts. */
type Step = [wait: string | null, send: string];
/** Each key is typed once the menu has been drawn again. */
const press = (...keys: string[]): Step[] => keys.map((key) => ['Choose another folder...', key]);
/** The menu hides the cursor each time it opens, so this waits for it to come back. */
const REOPENED: Step = ['\x1b[?25l', ''];
/** Asks for another folder, is turned down, and takes the home folder instead. */
const turnedDown = [...press(DOWN, RETURN), REOPENED, ...press(UP, RETURN)];
/** osascript logs lines of its own like this one; none may show or be read as the folder. */
const OSA_NOISE = 'osascript: a line of its own';

interface Piped {
  os?: 'Darwin' | 'Linux';
  /** Folders and files to make first, and where to start, all under the test's root; HOME is `home`. */
  dirs?: string[];
  files?: string[];
  links?: [link: string, to: string][];
  cwd?: string;
  /** Export PWD as `cwd` was typed, as a shell does. */
  typedPwd?: boolean;
  /** What the Mac's folder window answers: a folder under the root or an absolute one, empty when closed. */
  answer?: string;
  /** The folder window cannot open. */
  fails?: boolean;
  args?: string[];
  env?: Record<string, string>;
  /** What is typed in the terminal. Without it there is no terminal. */
  steps?: Step[];
}

interface Ran {
  code: number | null;
  output: string;
  terminalKept: boolean;
  stepsLeft: number;
  at: (p: string) => string;
  args: string[] | undefined;
  askedWindow: boolean;
}

/**
 * `curl ... | sh`: install.sh is the shell's standard input, on stand-ins for uname, osascript and ln.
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
    standIn('osascript', `echo asked >>"$OSA_LOG"\necho '${OSA_NOISE}' >&2\n[ -z "$OSA_FAIL" ] || exit 1\nprintf '%s\\n' "$OSA_ANSWER"`);
    standIn('ln', 'case "${LN_FAIL:+$3}" in */.mera-news-pod) exit 1 ;; esac\nexec /bin/ln "$@"');

    const run = async (p: Piped): Promise<Ran> => {
      for (const f of ['record.json', 'osascript.log']) fs.rmSync(at(f), { force: true });
      const options = {
        cwd: at(p.cwd ?? 'home'),
        env: {
          ...env,
          PATH: `${at('bin')}${path.delimiter}${process.env.PATH}`,
          TERM: 'xterm-256color',
          FAKE_OS: system,
          FAKE_ARCH: system === 'Darwin' ? 'arm64' : 'x86_64',
          OSA_LOG: at('osascript.log'),
          OSA_ANSWER: p.answer && (path.isAbsolute(p.answer) ? p.answer : `${root}/${p.answer}`),
          OSA_FAIL: p.fails ? '1' : '',
          ...(p.typedPwd && { PWD: at(p.cwd!) }),
          ...p.env,
        },
      };
      // A shared umask, so a folder that is for this person only was made so on purpose.
      const command = ['sh', '-c', 'umask 002; exec "$0" "$@"', shell, '-s', '--', ...(p.args ?? [])];
      let result: Pick<Ran, 'code' | 'output' | 'terminalKept' | 'stepsLeft'>;
      if (p.steps) {
        const r = await exec('python3', [PTY, script, JSON.stringify(p.steps), '15', ...command], options);
        assert.equal(r.code, 0, r.stderr);
        result = JSON.parse(r.stdout);
        assert.equal(result.stepsLeft, 0, result.output);
      } else {
        const r = await exec(command[0]!, command.slice(1), options, fs.readFileSync(script, 'utf8'));
        result = { code: r.code, output: r.stdout + r.stderr, terminalKept: true, stepsLeft: 0 };
      }
      const recorded = fs.existsSync(at('record.json')) ? (JSON.parse(fs.readFileSync(at('record.json'), 'utf8')) as { args: string[] }) : undefined;
      return { ...result, at, args: recorded?.args, askedWindow: fs.existsSync(at('osascript.log')) };
    };
    const first = await run(o);
    await then?.(first, run);
    return first;
  });
}

/** The two usual paths lead into `place`, which is for this person only and holds the version. */
function assertSaved(r: Ran, place: string) {
  assert.equal(r.code, 0, r.output);
  assert.equal(r.terminalKept, true);
  assert.equal(fs.readlinkSync(r.at('home/.mera-news')), place);
  assert.equal(fs.readlinkSync(r.at('home/.mera-news-pod')), path.join(place, 'my-data'));
  for (const d of [place, path.join(place, 'my-data')]) assert.equal(fs.statSync(d).mode & 0o777, 0o700, d);
  assert.ok(fs.existsSync(path.join(place, 'versions', VERSION, 'server', 'server.cjs')));
  assert.deepEqual(r.args, ['setup', '--desktop-icon']);
  assert.ok(r.output.includes(`is installed in ${place}`), r.output);
}

/** `into` is the folder under the root that gets 'Mera News'. `mac` needs the real Mac's /bin/sh and disk. */
const chosen: (Piped & { name: string; into: string; says?: RegExp; mac?: boolean })[] = [
  { name: 'Return picks the home folder', into: 'home', steps: press(RETURN) },
  { name: 'Down and Return pick this folder, spaces and all', cwd: 'home/my stuff', dirs: ['home/my stuff'], into: 'home/my stuff', steps: press(DOWN, RETURN) },
  {
    name: 'keys typed before the menu do not answer it',
    cwd: 'home/my stuff',
    dirs: ['home/my stuff'],
    into: 'home',
    steps: [[null, DOWN + RETURN], ...press(RETURN)],
  },
  { name: "the folder window's answer is used, its log lines are not", dirs: ['home/picked'], answer: 'home/picked/', into: 'home/picked', steps: press(DOWN, RETURN) },
  { name: 'a closed folder window goes back to the menu', answer: '', into: 'home', steps: turnedDown },
  {
    name: 'a folder window that cannot open asks for a typed path',
    fails: true,
    dirs: ['home/my apps'],
    into: 'home/my apps',
    steps: [...press(DOWN, RETURN), ['Type the folder: ', '~/my apps\r']],
  },
  {
    name: 'a typed relative path works with CDPATH set',
    os: 'Linux',
    cwd: 'home/my stuff',
    dirs: ['home/my stuff', 'home/apps'],
    env: { CDPATH: '..' },
    into: 'home/apps',
    steps: [...press(DOWN, DOWN, RETURN), ['Type the folder: ', 'apps\r']],
  },
  {
    name: 'a folder that holds only an unfinished install is taken again',
    // macOS keeps ._ files beside the real ones on some drives.
    files: ['home/left/Mera News/versions/x', 'home/left/Mera News/._versions'],
    answer: 'home/left/',
    into: 'home/left',
    steps: press(DOWN, RETURN),
  },
  {
    name: 'Linux takes a typed ~/ path',
    os: 'Linux',
    dirs: ['home/my apps'],
    into: 'home/my apps',
    steps: [...press(DOWN, RETURN), ['Type the folder: ', '~/my apps\r']],
  },
  {
    name: 'Desktop is refused on macOS, also as the starting folder',
    cwd: 'home/Desktop',
    dirs: ['home/Desktop'],
    answer: 'home/Desktop/',
    says: /cannot run from Desktop, Documents, Downloads/,
    into: 'home',
    steps: turnedDown,
  },
  {
    // The shell keeps the name as it was typed in PWD; the disk's own name is what counts.
    name: 'Desktop typed in lower case is still Desktop',
    mac: true,
    cwd: 'home/desktop',
    dirs: ['home/Desktop'],
    typedPwd: true,
    answer: 'home/desktop/',
    says: /cannot run from Desktop, Documents, Downloads/,
    into: 'home',
    steps: turnedDown,
  },
  {
    name: 'a temporary folder outside HOME is refused, also as the starting folder',
    cwd: outside,
    answer: `${outside}/`,
    says: /The system empties this folder by itself/,
    into: 'home',
    steps: turnedDown,
  },
  {
    name: "a 'Mera News' folder with files in it is refused",
    files: ['home/full/Mera News/kept'],
    answer: 'home/full/',
    says: /full\/Mera News already has files in it\./,
    into: 'home',
    steps: turnedDown,
  },
];

const hidden: (Piped & { name: string })[] = [
  { name: 'an existing ~/.mera-news', dirs: ['home/.mera-news'], steps: [] },
  { name: 'an existing ~/.mera-news-pod', dirs: ['home/.mera-news-pod'], steps: [] },
  { name: 'an argument', args: ['--no-open'], steps: [] },
  { name: 'MERA_POD_HOME', env: { MERA_POD_HOME: '/nowhere' }, steps: [] },
  { name: 'CI', env: { CI: 'true' }, steps: [] },
  { name: 'TERM=dumb', env: { TERM: 'dumb' }, steps: [] },
  { name: 'no terminal' },
];

const interrupted: (Piped & { name: string })[] = [
  { name: 'Ctrl-C at the menu', steps: press('\x03') },
  { name: 'Ctrl-\\ at the menu', steps: press('\x1c') },
  { name: 'Ctrl-C at the typed path', os: 'Linux', steps: [...press(DOWN, RETURN), ['Type the folder: ', '\x03']] },
];

/** A first try that fails; `leaves` is what it keeps in the chosen folder. */
const retried: { name: string; env: Record<string, string>; says: RegExp; leaves: string[] }[] = [
  { name: 'a failed download', env: { MERA_NEWS_RELEASE_BASE: 'http://127.0.0.1:1' }, says: /the download of \S+ failed\./, leaves: [] },
  { name: 'links that cannot be made', env: { LN_FAIL: '1' }, says: /the links to .* could not be made/, leaves: ['versions'] },
];

/** A first install that went into a chosen folder. */
const linked: Piped = {
  dirs: ['home/usb/Mera News/my-data'],
  links: [
    ['home/.mera-news', 'home/usb/Mera News'],
    ['home/.mera-news-pod', 'home/usb/Mera News/my-data'],
  ],
  steps: [],
};

// Every case has its own home and release server.
describe('curl | sh', { concurrency: 8 }, () => {
  for (const shell of shells) {
    for (const c of chosen) {
      test(`${shell}: ${c.name}`, { skip: !target || (c.mac && (process.platform !== 'darwin' || shell !== 'sh')) }, async () => {
        const r = await piped(shell, c);
        assertSaved(r, r.at(`${c.into}/Mera News`));
        assert.equal(r.output.includes('This folder'), c.cwd === 'home/my stuff', r.output);
        assert.equal(r.output.includes('Type the folder'), c.os === 'Linux' || !!c.fails, r.output);
        assert.equal(r.askedWindow, c.answer !== undefined || !!c.fails);
        assert.equal(r.output.includes(OSA_NOISE), false, r.output);
        if (c.says) assert.match(r.output, c.says);
        if (c.says) for (const f of c.files ?? []) assert.deepEqual(fs.readdirSync(path.dirname(r.at(f))), [path.basename(f)]);
      });
    }

    for (const c of hidden) {
      test(`${shell}: no question with ${c.name}`, { skip: !target }, async () => {
        const r = await piped(shell, c);
        assert.equal(r.code, 0, r.output);
        assert.doesNotMatch(r.output, /Where would you like/);
        assert.deepEqual(r.args, ['setup', ...(c.args ?? [])]);
        assert.equal(fs.lstatSync(r.at('home/.mera-news')).isDirectory(), true);
        assert.equal(fs.existsSync(r.at('home/Mera News')), false);
      });
    }

    for (const c of interrupted) {
      test(`${shell}: ${c.name} installs nothing and gives the terminal back`, { skip: !target }, async () => {
        const r = await piped(shell, c);
        assert.equal(r.code, 130, r.output);
        assert.equal(r.terminalKept, true);
        assert.match(r.output, /Mera News was not installed\./);
        // macOS's own python3, which runs the terminal here, keeps a cache in HOME/Library.
        assert.deepEqual(fs.readdirSync(r.at('home')).filter((n) => n !== 'Library'), []);
        assert.equal(r.args, undefined);
      });
    }

    for (const c of retried) {
      test(`${shell}: after ${c.name}, the next run asks again and takes the same folder`, { skip: !target }, async () => {
        await piped(shell, { env: c.env, steps: press(RETURN) }, async (first, run) => {
          assert.equal(first.code, 1, first.output);
          assert.match(first.output, c.says);
          assert.equal(first.args, undefined);
          for (const link of ['home/.mera-news', 'home/.mera-news-pod']) assert.equal(fs.lstatSync(first.at(link), { throwIfNoEntry: false }), undefined, link);
          assert.deepEqual(fs.readdirSync(first.at('home/Mera News')), c.leaves);
          const second = await run({ steps: press(RETURN) });
          assertSaved(second, second.at('home/Mera News'));
        });
      });
    }

    test(`${shell}: installed again through the links, the icon comes back only when the launcher is gone`, { skip: !target }, async () => {
      await piped(shell, linked, async (gone, run) => {
        assert.equal(gone.code, 0, gone.output);
        assert.doesNotMatch(gone.output, /Where would you like/);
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

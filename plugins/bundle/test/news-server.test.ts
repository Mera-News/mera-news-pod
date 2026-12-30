import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { newsServerNeed, pointCurrent, type NewsServerNeed } from '../../web/src/app-home';
import {
  faultOf,
  getNewsServer,
  newsServerView,
  oldStore,
  readEvery,
  removeNewsServer,
  saveEvery,
  sweepNewsServer,
  toNewsError,
  type GetNewsServer,
} from '../src/launcher/news-server';
import { newsServerAsset } from '../src/launcher/update';
import { pack, startReleases, type Releases } from './fixtures/releases';

const platform = process.platform;
const ID = '2cfd05eb763c';
const tmp = (p = 'news-server-') => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p)));
const write = (file: string, text = 'x') => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const cli = (dir: string) => path.join(dir, 'local', 'dist', 'cli.mjs');

let releases: Releases;
let archive: Buffer;
before(async () => {
  const dir = tmp('news-asset-');
  // Random bytes do not compress, so the download is large enough to arrive in pieces.
  write(cli(dir), 'program');
  fs.writeFileSync(path.join(dir, 'local', 'weights'), randomBytes(300_000));
  write(path.join(dir, 'VERSION'), `${ID}\n`);
  archive = pack(dir);
  releases = await startReleases();
  releases.add('2.0.0', newsServerAsset(ID, platform), archive);
  // A release whose archive holds another news server than its name says.
  fs.writeFileSync(path.join(dir, 'VERSION'), 'bbbbbbbbbbbb\n');
  releases.add('3.0.0', newsServerAsset(ID, platform), pack(dir));
});
after(() => releases.close());

const need = (over: Partial<NewsServerNeed> = {}): NewsServerNeed => ({ id: ID, bytes: archive.length, unpackedBytes: 300_100, modelBytes: 7, ...over });

/** An app home on version 2.0.0, which needs the news server `n` (none: no news-server.json). */
function home(n: NewsServerNeed | null = need()): string {
  const app = tmp();
  const version = path.join(app, 'versions', '2.0.0');
  fs.mkdirSync(version, { recursive: true });
  if (n) fs.writeFileSync(path.join(version, 'news-server.json'), JSON.stringify(n));
  pointCurrent(app, version, platform);
  return app;
}

const get = (app: string, over: Partial<GetNewsServer> = {}) =>
  getNewsServer({ appHome: app, version: '2.0.0', need: need(), platform, fetchImpl: fetch, base: releases.base, ...over });
const programs = (app: string) => (fs.existsSync(path.join(app, 'news-server')) ? fs.readdirSync(path.join(app, 'news-server')).sort() : []);
const codeOf = async (app: string, over: Partial<GetNewsServer> = {}, n = need()) => {
  try {
    await get(app, { ...over, need: n });
  } catch (e) {
    return toNewsError(e, app, n).code;
  }
  return 'no error';
};

test('a download is checked, unpacked and appears only when complete', async () => {
  const app = home();
  const phases: string[] = [];
  const dest = path.join(app, 'news-server', ID);
  await get(app, { onUnpack: () => phases.push(`unpacking, there: ${fs.existsSync(dest)}`) });
  assert.deepEqual(phases, ['unpacking, there: false']);
  assert.equal(fs.readFileSync(cli(dest), 'utf8'), 'program');
  assert.equal(fs.readFileSync(path.join(dest, 'VERSION'), 'utf8').trim(), ID);
  assert.deepEqual(programs(app), [ID], 'no download or partial folder is left');
});

test('progress counts real bytes up to the size named in news-server.json', async () => {
  const app = home();
  const counts: number[] = [];
  let done = 0;
  await get(app, { onBytes: (n) => counts.push((done += n)) });
  assert.equal(counts.at(-1), newsServerNeed(path.join(app, 'current'))!.bytes);
  assert.ok(counts.length > 1, 'the bytes come as they arrive');
});

test('cancel leaves nothing behind, and a new download starts clean', async () => {
  const app = home();
  const name = newsServerAsset(ID, platform);
  releases.fault(name, 'slow');
  const ac = new AbortController();
  try {
    await assert.rejects(get(app, { signal: ac.signal, onBytes: () => ac.abort() }));
  } finally {
    releases.fault(name, null);
  }
  assert.deepEqual(programs(app), []);
  await get(app);
  assert.deepEqual(programs(app), [ID]);
});

test('a cut connection, no network, a refused release, a wrong sum and no space each give their code', async () => {
  const name = newsServerAsset(ID, platform);
  for (const [fault, code] of [['cut', 'news_server_cut'], ['refused', 'news_server_release'], ['sum', 'news_server_checksum']] as const) {
    const app = home();
    releases.fault(name, fault);
    try {
      assert.equal(await codeOf(app), code, fault);
    } finally {
      releases.fault(name, null);
    }
    assert.deepEqual(programs(app), [], fault);
  }
  assert.equal(await codeOf(home(), { base: 'http://127.0.0.1:9' }), 'news_server_offline');
  assert.equal(await codeOf(home(), { version: '9.9.9' }), 'news_server_release');
  const other = home();
  assert.equal(await codeOf(other, { version: '3.0.0' }), 'news_server_release', 'another VERSION');
  assert.deepEqual(programs(other), []);
  const asked = releases.asked.length;
  const huge = need({ unpackedBytes: 1e18 });
  assert.equal(await codeOf(home(huge), {}, huge), 'news_server_no_space');
  assert.equal(releases.asked.length, asked, 'the space is checked before the first byte');
});

test('cancel ends the unpacking too', { skip: platform === 'win32' }, async () => {
  const app = home();
  const bin = tmp();
  fs.writeFileSync(path.join(bin, 'tar'), '#!/bin/sh\nexec sleep 5\n', { mode: 0o755 });
  const saved = process.env.PATH;
  const ac = new AbortController();
  let at = 0;
  process.env.PATH = `${bin}:${saved}`;
  try {
    await assert.rejects(get(app, { signal: ac.signal, onUnpack: () => setTimeout(() => ((at = Date.now()), ac.abort()), 300) }));
  } finally {
    process.env.PATH = saved;
  }
  assert.ok(Date.now() - at < 2_000, 'it does not wait for tar');
  assert.deepEqual(programs(app), []);
});

test('an interrupted earlier try is swept at start, and what a person keeps there is not', () => {
  const app = home();
  for (const d of [`news-server/${ID}.download`, `news-server/${ID}.partial`, 'news-server.removing', 'store.removing', 'versions/2.0.0/store.removing']) write(path.join(app, d, 'x'));
  write(path.join(app, 'news-server', '000000000000', 'VERSION'), '000000000000\n');
  // A backup of the news, and files in a folder the person linked news-server to.
  for (const f of ['store/news.db', 'store.old/news.db', 'news-server.old/x', 'news-server/notes.txt', 'news-server/photos/a.jpg']) write(path.join(app, f));
  sweepNewsServer(app);
  assert.deepEqual(programs(app), ['notes.txt', 'photos']);
  assert.deepEqual(fs.readdirSync(app).sort(), ['current', 'news-server', 'news-server.old', 'store', 'store.old', 'versions']);
  assert.ok(fs.existsSync(path.join(app, 'store.old', 'news.db')));
  assert.deepEqual(fs.readdirSync(path.join(app, 'versions', '2.0.0')), ['news-server.json']);
});

/** versions/<v>/store as Mera News <v> carried it. */
const carried = (app: string, v: string) => {
  const dir = path.join(app, 'versions', v, 'store');
  write(cli(dir), `program of ${v}`);
  write(path.join(dir, 'local', 'node_modules', 'dep', 'index.js'));
  if (platform !== 'win32') {
    fs.mkdirSync(path.join(dir, 'local', 'node_modules', '.bin'));
    fs.symlinkSync('../dep/index.js', path.join(dir, 'local', 'node_modules', '.bin', 'dep'));
  }
  return dir;
};

test('the store of 0.4.25 is copied, and stays where it was', async () => {
  const app = home();
  const from = carried(app, '0.4.25');
  write(path.join(from, '..', 'THIRD-PARTY-NOTICES'), 'licences');
  assert.equal(oldStore(app, ID), from);
  const huge = need({ unpackedBytes: 1e18 });
  assert.equal(await codeOf(app, {}, huge), 'news_server_no_space', 'a copy needs room too');
  const asked = releases.asked.length;
  await get(app);
  assert.equal(releases.asked.length, asked, 'nothing is downloaded');
  const dest = path.join(app, 'news-server', ID);
  assert.equal(fs.readFileSync(cli(dest), 'utf8'), 'program of 0.4.25');
  assert.equal(fs.readFileSync(path.join(dest, 'VERSION'), 'utf8').trim(), ID);
  assert.equal(fs.readFileSync(path.join(dest, 'THIRD-PARTY-NOTICES'), 'utf8'), 'licences');
  if (platform !== 'win32') assert.equal(fs.readlinkSync(path.join(dest, 'local', 'node_modules', '.bin', 'dep')), '../dep/index.js');
  assert.ok(fs.existsSync(cli(from)));
});

test('the store of 0.4.22 is not reused', async () => {
  const app = home();
  carried(app, '0.4.22');
  assert.equal(oldStore(app, ID), null);
  await get(app);
  assert.equal(fs.readFileSync(cli(path.join(app, 'news-server', ID)), 'utf8'), 'program');
  carried(app, '0.4.25');
  assert.equal(oldStore(app, 'aaaaaaaaaaaa'), null, 'another news server is not that program');
});

test('the sweep keeps what current and previous need', () => {
  const app = home();
  write(path.join(app, 'versions', '1.0.0', 'news-server.json'), JSON.stringify(need({ id: 'bbbbbbbbbbbb' })));
  fs.writeFileSync(path.join(app, 'previous'), '1.0.0\n');
  for (const id of [ID, 'bbbbbbbbbbbb', 'cccccccccccc']) write(path.join(app, 'news-server', id, 'VERSION'), `${id}\n`);
  sweepNewsServer(app);
  assert.deepEqual(programs(app), [ID, 'bbbbbbbbbbbb']);
});

test('remove takes the program alone, or with its news and sources', async () => {
  for (const deleteData of [false, true]) {
    const app = home();
    write(cli(path.join(app, 'news-server', ID)));
    const old = carried(app, '0.4.25');
    write(path.join(app, 'store', 'news.db'), '12345');
    write(path.join(app, 'store.old', 'news.db'), 'a backup');
    assert.equal(newsServerView(app, false).dataBytes, 5);
    const removed = removeNewsServer(app, deleteData);
    // Out of the way at once; the disk space comes back a moment later.
    assert.equal(newsServerView(app, false).state, 'not_downloaded');
    assert.equal(oldStore(app, ID), null);
    assert.equal(fs.existsSync(old), false);
    assert.equal(fs.existsSync(path.join(app, 'store', 'news.db')), !deleteData);
    await removed;
    assert.deepEqual(fs.readdirSync(app).sort(), ['current', ...(deleteData ? [] : ['store']), 'store.old', 'versions']);
  }
});

test('a version without news-server.json is unsupported', () => {
  const app = home(null);
  carried(app, '0.4.25');
  const view = newsServerView(app, true);
  assert.equal(view.state, 'unsupported');
  assert.deepEqual([view.bytes, view.diskBytes, view.modelBytes, view.update], [null, null, null, null]);
  assert.equal(view.running, 'off');
});

test('the fetch interval is 30 until it is set, and lives beside the store port', () => {
  const app = home();
  const file = path.join(app, 'launcher.json');
  assert.equal(readEvery(app), 30);
  fs.writeFileSync(file, JSON.stringify({ storePort: 4455 }));
  assert.equal(readEvery(app), 30);
  for (const every of [null, 30, 1440]) {
    saveEvery(app, every);
    assert.equal(readEvery(app), every);
    assert.equal(newsServerView(app, false).everyMinutes, every);
  }
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).storePort, 4455);
  for (const bad of ['{"everyMinutes":5}', '{"everyMinutes":1441}', '{"everyMinutes":"60"}', '{nope']) {
    fs.writeFileSync(file, bad);
    assert.equal(readEvery(app), 30, bad);
  }
  assert.deepEqual(fs.readdirSync(app).sort(), ['current', 'launcher.json', 'versions']);
});

test('why it stopped is its last refusal line, with no message for a plain error', () => {
  const line = (code: string, message: string) => JSON.stringify({ ok: false, code, message, fix: null });
  assert.equal(faultOf(''), null);
  assert.equal(faultOf('{"event":"serve_start"}\nTypeError: boom\n{"ok":true}\n'), null);
  assert.deepEqual(faultOf(`${line('store_busy', 'first')}\n${line('store_too_old', 'Saved by a newer version.')}\nnoise\n`), { code: 'store_too_old', message: 'Saved by a newer version.' });
  assert.deepEqual(faultOf(line('error', 'listen EADDRINUSE 127.0.0.1')), { code: 'error', message: null });
  assert.equal(faultOf(line('store_busy', 'x'.repeat(400)))!.message!.length, 300);
});

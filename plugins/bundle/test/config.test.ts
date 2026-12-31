import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { appKeyBelongs, ensureConfig } from '../src/config';

/** A folder like the plugin's server folder: the two plugin files the app ships. */
function serverDir(files = ['mcp-plugin.cjs', 'web-plugin.cjs']): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'bundle-server-'));
  for (const f of files) writeFileSync(path.join(dir, f), '');
  return dir;
}
const home = () => path.join(mkdtempSync(path.join(os.tmpdir(), 'bundle-config-')), 'home');
const plugins = (h: string) => (JSON.parse(readFileSync(path.join(h, 'pod.json'), 'utf8')).plugins as { package: string; config?: { port?: number } }[]).map((p) => p.package);

test('the first run names the website after mcp, unless the setting turns it off', async () => {
  const dir = serverDir();
  const on = home();
  const port = await ensureConfig(on, dir, {});
  assert.deepEqual(plugins(on), [path.join(dir, 'mcp-plugin.cjs'), path.join(dir, 'web-plugin.cjs')]);
  const written = JSON.parse(readFileSync(path.join(on, 'pod.json'), 'utf8'));
  assert.equal(written.plugins[0].config.port, port);
  assert.ok(Number.isInteger(written.plugins[1].config.port) && written.plugins[1].config.port !== port);
  for (const value of ['false', '0', 'FALSE', ' off ', 'no']) {
    const off = home();
    await ensureConfig(off, dir, { MERA_POD_WEB: value });
    assert.deepEqual(plugins(off), [path.join(dir, 'mcp-plugin.cjs')], value);
  }
  // An app that hands over an unset setting as its template, or as nothing, leaves the default: on.
  for (const value of ['true', '${user_config.web}', '']) {
    const h = home();
    await ensureConfig(h, dir, { MERA_POD_WEB: value });
    assert.equal(plugins(h).length, 2, value);
  }
});

test('a link to a data folder that is gone is refused in one plain sentence, and nothing is made', async () => {
  const h = home();
  // A junction on Windows, which needs no extra right; an ordinary link elsewhere.
  symlinkSync(path.join(path.dirname(h), 'unplugged', 'my-data'), h, 'junction');
  const target = readlinkSync(h);
  await assert.rejects(ensureConfig(h, serverDir(), {}), {
    message: `your data was in ${target}, and that folder is gone. Put it back or connect its drive. To start over without it, delete ${h}.`,
  });
  assert.deepEqual(readdirSync(path.dirname(h)), ['home']);
  assert.equal(readlinkSync(h), target);
});

test('later runs add, remove and move the bundled website, and keep its port', async () => {
  const h = home();
  const first = serverDir();
  await ensureConfig(h, first, { MERA_POD_WEB: 'false' });
  assert.equal(plugins(h).length, 1);
  await ensureConfig(h, first, {});
  assert.deepEqual(plugins(h), [path.join(first, 'mcp-plugin.cjs'), path.join(first, 'web-plugin.cjs')]);
  const webPort = JSON.parse(readFileSync(path.join(h, 'pod.json'), 'utf8')).plugins[1].config.port;

  // An update installs the plugin at a new path.
  const updated = serverDir();
  await ensureConfig(h, updated, {});
  assert.deepEqual(plugins(h), [path.join(updated, 'mcp-plugin.cjs'), path.join(updated, 'web-plugin.cjs')]);
  assert.equal(JSON.parse(readFileSync(path.join(h, 'pod.json'), 'utf8')).plugins[1].config.port, webPort);

  // A website file that is gone would stop the pod, the mcp tools with it.
  rmSync(path.join(updated, 'web-plugin.cjs'));
  await ensureConfig(h, updated, {});
  assert.deepEqual(plugins(h), [path.join(updated, 'mcp-plugin.cjs')]);

  writeFileSync(path.join(updated, 'web-plugin.cjs'), '');
  await ensureConfig(h, updated, {});
  await ensureConfig(h, updated, { MERA_POD_WEB: 'false' });
  assert.deepEqual(plugins(h), [path.join(updated, 'mcp-plugin.cjs')]);
});

test('the website always starts after mcp, and a website the person installed is left alone', async () => {
  const dir = serverDir();
  const h = home();
  mkdirSync(h, { recursive: true });
  const write = (list: object[]) => writeFileSync(path.join(h, 'pod.json'), JSON.stringify({ dataServer: { url: 'https://example.org' }, plugins: list }));
  write([{ package: '/old/web-plugin.cjs', config: { port: 1 } }, { package: 'my-plugin' }, { package: '/old/mcp-plugin.cjs', config: { port: 2 } }]);
  assert.equal(await ensureConfig(h, dir, {}), 2);
  assert.deepEqual(plugins(h), ['my-plugin', path.join(dir, 'mcp-plugin.cjs'), path.join(dir, 'web-plugin.cjs')]);

  write([{ package: 'mera-news-pod-mcp' }, { package: 'mera-news-pod-web', config: { port: 3 } }]);
  await ensureConfig(h, dir, {});
  assert.deepEqual(plugins(h), ['mera-news-pod-mcp', 'mera-news-pod-web'], 'no second web plugin');
  await ensureConfig(h, dir, { MERA_POD_WEB: 'false' });
  assert.deepEqual(plugins(h), ['mera-news-pod-mcp', 'mera-news-pod-web']);
});

test('serve mode, which has no app settings, never adds the website the person turned off, and still moves one that is there', async () => {
  const h = home();
  const dir = serverDir();
  await ensureConfig(h, dir, { MERA_POD_WEB: 'false' });
  const before = readFileSync(path.join(h, 'pod.json'), 'utf8');
  await ensureConfig(h, dir, {}, { addWeb: false });
  assert.equal(readFileSync(path.join(h, 'pod.json'), 'utf8'), before, 'pod.json is unchanged');

  await ensureConfig(h, dir, {});
  const updated = serverDir();
  await ensureConfig(h, updated, {}, { addWeb: false });
  assert.deepEqual(plugins(h), [path.join(updated, 'mcp-plugin.cjs'), path.join(updated, 'web-plugin.cjs')]);
});

test('the news server setting: an address is used on the first run and on later ones; empty or leftover text changes nothing', async () => {
  const dir = serverDir();
  const h = home();
  const url = () => JSON.parse(readFileSync(path.join(h, 'pod.json'), 'utf8')).dataServer.url as string;
  await ensureConfig(h, dir, { MERA_NEWS_DATA_SERVER_URL: '' });
  assert.equal(url(), 'https://api.mera.news', 'empty means Mera News');
  await ensureConfig(h, dir, { MERA_NEWS_DATA_SERVER_URL: ' http://127.0.0.1:3002 ' });
  assert.equal(url(), 'http://127.0.0.1:3002', 'a later run switches to the person\'s own server');
  for (const left of ['', '${user_config.data_server_url}', `'"'"'`, 'not a web address', 'ftp://x.example']) {
    await ensureConfig(h, dir, { MERA_NEWS_DATA_SERVER_URL: left });
    assert.equal(url(), 'http://127.0.0.1:3002', JSON.stringify(left));
  }
  await ensureConfig(h, dir, { MERA_NEWS_DATA_SERVER_URL: 'https://api.mera.news' });
  assert.equal(url(), 'https://api.mera.news', 'Mera News again, by its address');
  const fresh = home();
  await ensureConfig(fresh, dir, { MERA_NEWS_DATA_SERVER_URL: '${user_config.data_server_url}' });
  assert.equal(JSON.parse(readFileSync(path.join(fresh, 'pod.json'), 'utf8')).dataServer.url, 'https://api.mera.news', 'leftover text on the first run means Mera News');
});

const readJson = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as Record<string, any>;
const podUrl = (h: string) => readJson(path.join(h, 'pod.json')).dataServer.url as string;
const secretsOf = (h: string) => readJson(path.join(h, 'secrets.json'));
/** A change on the website: the address in pod.json, every other key kept. */
const choose = (h: string, url: string, secrets: object) => {
  const file = path.join(h, 'pod.json');
  writeFileSync(file, JSON.stringify({ ...readJson(file), dataServer: { url } }));
  writeFileSync(path.join(h, 'secrets.json'), JSON.stringify(secrets), { mode: 0o600 });
};

test('the app\'s news server address applies when it changes, so a later choice on the website stays', async () => {
  const dir = serverDir();
  const h = home();
  const app = { MERA_NEWS_DATA_SERVER_URL: 'https://news.example.org' };
  await ensureConfig(h, dir, app);
  choose(h, 'https://api.mera.news', { dataApiKey: 'mera-key', meraApiKey: 'mera-key' });
  await ensureConfig(h, dir, app);
  assert.equal(podUrl(h), 'https://api.mera.news', 'the same setting again changes nothing');
  assert.equal(secretsOf(h).dataApiKey, 'mera-key');
  await ensureConfig(h, dir, { MERA_NEWS_DATA_SERVER_URL: '' });
  await ensureConfig(h, dir, { MERA_NEWS_DATA_SERVER_URL: 'https://other.example.org' });
  assert.equal(podUrl(h), 'https://other.example.org', 'another address in the app applies');
});

test('when the app\'s address moves the news server, no key goes to the new one unless it was saved for it', async () => {
  const dir = serverDir();
  const h = home();
  await ensureConfig(h, dir, {});
  writeFileSync(path.join(h, 'secrets.json'), JSON.stringify({ dataApiKey: 'mera-key', aiApiKey: 'ai' }), { mode: 0o600 });
  await ensureConfig(h, dir, { MERA_NEWS_DATA_SERVER_URL: 'https://news.example.org' });
  assert.deepEqual(secretsOf(h), { aiApiKey: 'ai', meraApiKey: 'mera-key' });

  writeFileSync(path.join(h, 'secrets.json'), JSON.stringify({ ...secretsOf(h), dataApiKey: 'own-key' }), { mode: 0o600 });
  await ensureConfig(h, dir, { MERA_NEWS_DATA_SERVER_URL: 'https://api.mera.news' });
  assert.equal(secretsOf(h).dataApiKey, 'mera-key', 'the saved Mera key comes back');
  assert.deepEqual(JSON.parse(secretsOf(h).otherServer), { url: 'https://news.example.org', apiKey: 'own-key' });

  await ensureConfig(h, dir, { MERA_NEWS_DATA_SERVER_URL: 'https://news.example.org' });
  assert.equal(secretsOf(h).dataApiKey, 'own-key');
});

test('pod.json is replaced whole, and a settings save made while the app starts is kept', async () => {
  const dir = serverDir();
  const h = home();
  await ensureConfig(h, dir, { MERA_POD_WEB: 'false' });
  const file = path.join(h, 'pod.json');
  const old = path.join(h, 'before.json');
  linkSync(file, old);
  const before = readFileSync(old, 'utf8');
  // The website is added back, which waits for a free port: the running pod saves a setting meanwhile.
  const writing = ensureConfig(h, dir, {});
  writeFileSync(path.join(h, 'saving.json'), JSON.stringify({ ...readJson(file), notify: { ntfy: { enabled: true } } }));
  renameSync(path.join(h, 'saving.json'), file);
  linkSync(file, path.join(h, 'saved.json'));
  const saved = readFileSync(file, 'utf8');
  await writing;
  assert.deepEqual(readJson(file).notify, { ntfy: { enabled: true } });
  assert.equal(plugins(h).length, 2);
  assert.equal(readFileSync(path.join(h, 'saved.json'), 'utf8'), saved, 'the old file is never written into, so a power cut leaves it whole');
  assert.equal(readFileSync(old, 'utf8'), before);
  assert.deepEqual(readdirSync(h).filter((f) => f.endsWith('.tmp')), []);
});

test('the app\'s news key goes only to the server the app means', () => {
  const app = 'https://news.example.org';
  const may = (url: string | null, setting?: string) => appKeyBelongs(url, { MERA_NEWS_DATA_SERVER_URL: setting });
  assert.equal(may('https://api.mera.news'), true);
  assert.equal(may('https://api.mera.news', 'https://api.mera.news'), true);
  assert.equal(may(app, app), true);
  assert.equal(may(app), false);
  assert.equal(may(null), false);
  // The reader chose Mera News on the website: the key for the app's own address stays home.
  assert.equal(may('https://api.mera.news', app), false);
});

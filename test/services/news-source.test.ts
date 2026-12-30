import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultSchemaPath, startFakeDataServer } from '../../src/testing';
import { createNewsSource } from '../../src/services/news-source';
import { removeDir } from '../remove-dir';

const KEY = 'mera_dk_live_0123456789abcdef';

async function setup(start = { dataServer: { url: 'http://127.0.0.1:9', other: 1 }, language: 'en' } as object) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pod-news-source-'));
  const paths = { configFile: path.join(home, 'pod.json'), secretsFile: path.join(home, 'secrets.json') };
  fs.writeFileSync(paths.configFile, JSON.stringify(start));
  const data = await startFakeDataServer({ schemaPath: defaultSchemaPath(), articles: [], topics: {}, apiKey: KEY });
  const service = createNewsSource({ paths, fetch, base: data.origin });
  const out: string[] = [];
  const write = (stream: NodeJS.WriteStream) => {
    const real = stream.write;
    stream.write = ((chunk: unknown) => (out.push(String(chunk)), true)) as typeof stream.write;
    return () => void (stream.write = real);
  };
  const restore = [write(process.stdout), write(process.stderr)];
  return {
    paths,
    service,
    out,
    read: (file: string) => fs.readFileSync(file, 'utf8'),
    async close() {
      restore.forEach((r) => r());
      await data.close();
      removeDir(home);
    },
  };
}

test('a refused key throws data_key_refused and changes no file', async () => {
  const s = await setup();
  try {
    const before = s.read(s.paths.configFile);
    await assert.rejects(s.service.set({ kind: 'mera', apiKey: 'wrong-key-0123456789' }), (e: any) => e.code === 'data_key_refused');
    assert.equal(s.read(s.paths.configFile), before);
    assert.ok(!fs.existsSync(s.paths.secretsFile));
  } finally {
    await s.close();
  }
});

test('a key the real server refuses with HTTP 200 and UNAUTHENTICATED is refused, though introspection answers without a key', async () => {
  const s = await setup();
  try {
    // The real data server's key guard runs on resolvers only: introspection answers any key, and a
    // resolver refuses a wrong one with HTTP 200 and an UNAUTHENTICATED error.
    const realServer = (async (_url: string, init: RequestInit) => {
      const { query } = JSON.parse(String(init.body)) as { query: string };
      const body = /__type|__schema/.test(query)
        ? { data: { __type: { fields: [] } } }
        : { data: null, errors: [{ message: 'Invalid API key', extensions: { code: 'UNAUTHENTICATED' } }] };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const service = createNewsSource({ paths: s.paths, fetch: realServer, base: 'https://data.example' });
    const before = s.read(s.paths.configFile);
    await assert.rejects(service.set({ kind: 'mera', apiKey: 'wrong-key-0123456789' }), (e: any) => e.code === 'data_key_refused');
    assert.equal(s.read(s.paths.configFile), before);
    assert.ok(!fs.existsSync(s.paths.secretsFile));
  } finally {
    await s.close();
  }
});

test('an accepted key is saved at 0600 with the address, the other pod.json keys kept, and is never logged', async () => {
  const s = await setup();
  try {
    assert.deepEqual(await s.service.set({ kind: 'mera', apiKey: ` ${KEY} ` }), { set: true });
    assert.equal(JSON.parse(s.read(s.paths.secretsFile)).dataApiKey, KEY);
    const config = JSON.parse(s.read(s.paths.configFile));
    assert.deepEqual(config, { dataServer: { url: 'https://api.mera.news', other: 1 }, language: 'en' });
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(s.paths.secretsFile).mode & 0o777, 0o600);
      assert.equal(fs.statSync(s.paths.configFile).mode & 0o777, 0o600);
    }
    assert.deepEqual(await s.service.get(), { kind: 'mera', url: 'https://api.mera.news', keySaved: true, keyFromApp: false, other: null });
    assert.ok(!s.out.join('').includes(KEY), 'the key is never printed');
  } finally {
    await s.close();
  }
});

test('a change saved to pod.json while the key is checked is kept', async () => {
  const s = await setup();
  try {
    const slow = (async () => {
      // The AI service is saved while the key check is in flight.
      const config = JSON.parse(s.read(s.paths.configFile));
      fs.writeFileSync(s.paths.configFile, JSON.stringify({ ...config, ai: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'm' } }));
      return new Response(JSON.stringify({ data: { recentArticleCount: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    await createNewsSource({ paths: s.paths, fetch: slow, base: 'https://data.example' }).set({ kind: 'mera', apiKey: KEY });
    const config = JSON.parse(s.read(s.paths.configFile));
    assert.deepEqual(config.ai, { baseUrl: 'http://127.0.0.1:11434/v1', model: 'm' });
    assert.equal(config.dataServer.url, 'https://api.mera.news');
  } finally {
    await s.close();
  }
});

test('a short key is bad_input and an unreachable server is data_server_unreachable, with nothing saved', async () => {
  const s = await setup();
  try {
    await assert.rejects(s.service.set({ kind: 'mera', apiKey: 'short' }), (e: any) => e.code === 'bad_input');
    const down = createNewsSource({ paths: s.paths, fetch, base: 'http://127.0.0.1:9' });
    await assert.rejects(down.set({ kind: 'mera', apiKey: KEY }), (e: any) => e.code === 'data_server_unreachable');
    assert.ok(!fs.existsSync(s.paths.secretsFile));
  } finally {
    await s.close();
  }
});

test('own sources take only a loopback address, keep a saved key, and get() names the kind of each address', async () => {
  const s = await setup();
  try {
    await s.service.set({ kind: 'mera', apiKey: KEY });
    await assert.rejects(s.service.set({ kind: 'own', url: 'https://example.com' }), (e: any) => e.code === 'bad_input');
    await assert.rejects(s.service.set({ kind: 'own', url: 'http://127.0.0.1:8787/x' }), (e: any) => e.code === 'bad_input');
    await s.service.set({ kind: 'own', url: 'http://127.0.0.1:8787' });
    assert.deepEqual(await s.service.get(), { kind: 'own', url: 'http://127.0.0.1:8787', keySaved: true, keyFromApp: false, other: null });
    fs.writeFileSync(s.paths.configFile, JSON.stringify({ dataServer: { url: 'https://news.example.org' } }));
    assert.equal((await s.service.get()).kind, 'other');
  } finally {
    await s.close();
  }
});

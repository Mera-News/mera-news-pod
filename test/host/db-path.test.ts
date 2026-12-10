import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appSchema, tableSchema } from '@nozbe/watermelondb';
import { loadConfig } from '../../src/config';
import { createNodeHost } from '../../src/host';
import { removeDir } from '../remove-dir';
import { closeAdapter } from './close-adapter';

test('the database is created exactly at the configured path, also when the home has a space, and not under the working directory', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pod db path-'));
  const home = path.join(root, 'my pod home');
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, 'pod.json'), JSON.stringify({ dataServer: { url: 'http://127.0.0.1:3002' }, ai: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'm' } }));
  const cfg = loadConfig(home, {});
  const { host } = createNodeHost(cfg, { llmTransport: { fake: true }, sink: () => {}, minLevel: 'debug' });
  fs.mkdirSync(cfg.paths.dataDir, { recursive: true });
  const before = fs.readdirSync(process.cwd()).sort();
  try {
    const schema = appSchema({ version: 1, tables: [tableSchema({ name: 'things', columns: [{ name: 'a', type: 'string' }] })] });
    const adapter = host.createDatabaseAdapter({ schema, dbName: 'ignored', jsi: true });
    await new Promise((resolve, reject) => (adapter as { batch: (ops: unknown[], cb: (r: unknown) => void) => void }).batch([], (r) => ((r as { error?: Error }).error ? reject((r as { error: Error }).error) : resolve(r))));
    closeAdapter(adapter);
    assert.ok(fs.existsSync(cfg.paths.dbFile));
    assert.ok(cfg.paths.dbFile.includes('my pod home'));
    assert.deepEqual(fs.readdirSync(process.cwd()).sort(), before);
  } finally {
    removeDir(root);
  }
});

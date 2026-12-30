// A loopback stand-in for GitHub releases: the two API answers the launcher reads and the assets,
// each of which a test can make fail in one way.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

export type Fault = 'refused' | 'cut' | 'sum' | 'slow';

export interface Releases {
  base: string;
  /** Every asset name asked for. */
  asked: string[];
  latest: string;
  add(version: string, name: string, body: Buffer): void;
  fault(name: string, f: Fault | null): void;
  close(): Promise<void>;
}

/** The entries of dir at the archive's root, as the release job packs them. */
export function pack(dir: string): Buffer {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pack-')), 'a');
  if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-czf', file, '-C', dir, '.']);
  else execFileSync('tar', ['-czf', file, '-C', dir, '.'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
  const body = fs.readFileSync(file);
  fs.rmSync(path.dirname(file), { recursive: true });
  return body;
}

export async function startReleases(): Promise<Releases> {
  const releases = new Map<string, Map<string, Buffer>>();
  const faults = new Map<string, Fault>();
  const asked: string[] = [];
  const held: (() => void)[] = [];
  const state = { latest: '' };
  let base = '';
  const sum = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  const server = http.createServer((req, res) => {
    const url = req.url ?? '';
    const tag = /^\/repos\/Mera-News\/mera-news-pod\/releases\/(?:latest|tags\/v(.+))$/.exec(url);
    if (tag) {
      const v = tag[1] ?? state.latest;
      const assets = releases.get(v);
      if (!assets) return res.writeHead(404).end();
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ tag_name: `v${v}`, assets: [...assets.keys(), 'SHA256SUMS'].map((name) => ({ name, size: assets.get(name)?.length, browser_download_url: `${base}/dl/${v}/${name}` })) }));
    }
    const [, , v, name] = url.split('/');
    const assets = releases.get(v);
    if (!assets) return res.writeHead(404).end();
    if (name === 'SHA256SUMS') return res.end([...assets].map(([n, b]) => `${faults.get(n) === 'sum' ? '0'.repeat(64) : sum(b)}  ${n}\n`).join(''));
    asked.push(name);
    const body = assets.get(name);
    const f = faults.get(name);
    if (!body || f === 'refused') return res.writeHead(body ? 500 : 404).end();
    res.writeHead(200, { 'content-length': body.length });
    if (f === 'cut') return res.write(body.subarray(0, Math.floor(body.length / 2)), () => res.destroy());
    // Half now, the rest when the fault is cleared: the download stays running until then.
    if (f === 'slow') return res.write(body.subarray(0, Math.floor(body.length / 2)), () => held.push(() => res.end(body.subarray(Math.floor(body.length / 2)))));
    res.end(body);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    base,
    asked,
    get latest() {
      return state.latest;
    },
    set latest(v: string) {
      state.latest = v;
    },
    add(version, name, body) {
      if (!releases.has(version)) releases.set(version, new Map());
      releases.get(version)!.set(name, body);
    },
    fault(name, f) {
      if (f) return void faults.set(name, f);
      faults.delete(name);
      for (const rest of held.splice(0)) rest();
    },
    close: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))),
  };
}

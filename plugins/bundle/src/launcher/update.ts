// Updates of the one-command install: find a newer release, download and verify it, switch the
// current link to it, and keep or roll back the switch after its first start (the trial).
// The supervisor owns the timing; this module only touches files under the app home.
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { appPaths, pointCurrent } from '../../../web/src/app-home';

const REPO = 'Mera-News/mera-news-pod-plugins';
const HEADERS = { 'User-Agent': 'mera-news', Accept: 'application/vnd.github+json' };
const API_TIMEOUT_MS = 10_000;
// shortcut: one whole-download limit, not a stall timer; upgrade if slow links fail inside it.
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)$/;

export interface UpdateFile {
  current: string;
  latest: string | null;
  failed: string | null;
  checkedAt: string;
}

export interface UpdateOptions {
  appHome: string;
  version: string;
  platform: NodeJS.Platform;
  fetchImpl: typeof fetch;
  base?: string;
  arch?: string;
}

interface Release {
  tag_name?: unknown;
  assets?: { name?: unknown; browser_download_url?: unknown }[];
}

/** The release asset for this computer: mera-news-<v>-<darwin-arm64|darwin-x64|linux-x64|win-x64>.<tar.gz|zip>. */
export function assetName(v: string, platform: NodeJS.Platform, arch: string = process.arch): string {
  return platform === 'win32' ? `mera-news-${v}-win-${arch}.zip` : `mera-news-${v}-${platform}-${arch}.tar.gz`;
}

function parse(v: string): number[] | null {
  const m = SEMVER.exec(v);
  return m ? m.slice(1).map(Number) : null;
}

function newer(a: number[], b: number[]): boolean {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

const baseOf = (base?: string) => (base ?? process.env.MERA_NEWS_RELEASES_URL ?? 'https://api.github.com').replace(/\/+$/, '');

async function getRelease(fetchImpl: typeof fetch, url: string): Promise<Release> {
  const res = await fetchImpl(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(API_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`The release check answered ${res.status}.`);
  return (await res.json()) as Release;
}

function assetUrl(release: Release, name: string): string | null {
  const a = release.assets?.find((x) => x.name === name);
  return a && typeof a.browser_download_url === 'string' ? a.browser_download_url : null;
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8').trim() || null;
  } catch {
    return null;
  }
}

function writeUpdate(appHome: string, patch: Partial<UpdateFile>): UpdateFile {
  const file = appPaths(appHome).updateFile;
  const old = readJson(file) ?? {};
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  const next: UpdateFile = {
    current: str(old.current) ?? '',
    latest: str(old.latest),
    failed: str(old.failed),
    checkedAt: str(old.checkedAt) ?? '',
    ...patch,
  };
  fs.mkdirSync(appHome, { recursive: true });
  writeAtomic(file, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

/** Asks for the latest release and records in update.json whether it is one to offer. */
export async function checkForUpdate(o: UpdateOptions): Promise<UpdateFile> {
  const release = await getRelease(o.fetchImpl, `${baseOf(o.base)}/repos/${REPO}/releases/latest`);
  const recorded = readJson(appPaths(o.appHome).updateFile)?.failed;
  const failed = typeof recorded === 'string' ? recorded : null;
  const tag = typeof release.tag_name === 'string' ? parse(release.tag_name) : null;
  const mine = parse(o.version);
  const v = tag?.join('.') ?? null;
  const offer =
    v && tag && mine && newer(tag, mine) && v !== failed && assetUrl(release, assetName(v, o.platform, o.arch)) && assetUrl(release, 'SHA256SUMS') ? v : null;
  return writeUpdate(o.appHome, { current: o.version, latest: offer, failed, checkedAt: new Date().toISOString() });
}

async function download(fetchImpl: typeof fetch, url: string, base: string, file: string, ms: number): Promise<void> {
  // The sums are only worth checking if they come over the same kind of link as the release answer.
  if (new URL(url).protocol !== new URL(base).protocol) throw new Error(`Refused a download over ${new URL(url).protocol}`);
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'mera-news', Accept: 'application/octet-stream' }, redirect: 'follow', signal: AbortSignal.timeout(ms) });
  if (!res.ok || !res.body) throw new Error(`The download answered ${res.status}.`);
  await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), fs.createWriteStream(file));
}

async function sha256(file: string): Promise<string> {
  const h = createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}

/** Downloads release <v>, checks its SHA-256 sum and VERSION, and leaves it at versions/<v>. */
export async function downloadVersion(o: UpdateOptions): Promise<string> {
  const v = o.version;
  if (!parse(v) || v.startsWith('v')) throw new Error(`Not a version: ${v}`);
  const { versions } = appPaths(o.appHome);
  const dest = path.join(versions, v);
  const dl = `${dest}.download`;
  const partial = `${dest}.partial`;
  const base = baseOf(o.base);
  const name = assetName(v, o.platform, o.arch);
  const release = await getRelease(o.fetchImpl, `${base}/repos/${REPO}/releases/tags/v${v}`);
  const archiveUrl = assetUrl(release, name);
  const sumsUrl = assetUrl(release, 'SHA256SUMS');
  if (!archiveUrl || !sumsUrl) throw new Error(`Release ${v} has no ${name} or SHA256SUMS.`);
  fs.rmSync(dl, { recursive: true, force: true });
  fs.rmSync(partial, { recursive: true, force: true });
  fs.mkdirSync(dl, { recursive: true });
  try {
    await download(o.fetchImpl, sumsUrl, base, path.join(dl, 'SHA256SUMS'), API_TIMEOUT_MS);
    const archive = path.join(dl, name);
    await download(o.fetchImpl, archiveUrl, base, archive, DOWNLOAD_TIMEOUT_MS);
    // sha256sum lines: "<hex>  <name>", or "<hex> *<name>" in binary mode.
    const want = fs
      .readFileSync(path.join(dl, 'SHA256SUMS'), 'utf8')
      .split(/\r?\n/)
      .map((l) => /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(l.trim()))
      .find((m) => m?.[2] === name)?.[1]
      .toLowerCase();
    if (!want || want !== (await sha256(archive))) throw new Error(`The download of Mera News ${v} does not match its SHA-256 sum, so it was not installed.`);
    fs.mkdirSync(partial, { recursive: true });
    // Windows' own tar (bsdtar) reads the .zip; a tar earlier on PATH (Git's) may not.
    const tar = o.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    await promisify(execFile)(tar, [o.platform === 'win32' ? '-xf' : '-xzf', archive, '-C', partial]);
    if (readText(path.join(partial, 'VERSION')) !== v) throw new Error(`The download of Mera News ${v} carries another VERSION, so it was not installed.`);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(partial, dest);
    return dest;
  } catch (e) {
    fs.rmSync(partial, { recursive: true, force: true });
    throw e;
  } finally {
    fs.rmSync(dl, { recursive: true, force: true });
  }
}

/** The version the current link points at, or null. */
function currentVersion(appHome: string): string | null {
  try {
    return path.basename(fs.realpathSync(appPaths(appHome).current));
  } catch {
    return null;
  }
}

/** Points current at versions/<v>, remembering the version it left as previous and <v> as on trial. */
export function switchTo(appHome: string, v: string, platform: NodeJS.Platform): void {
  const p = appPaths(appHome, platform);
  const from = currentVersion(appHome);
  if (from && from !== v) writeAtomic(p.previous, `${from}\n`);
  writeAtomic(p.pendingUpdate, `${v}\n`);
  pointCurrent(appHome, path.join(p.versions, v), platform);
}

/** The version on trial, or null when the last switch is settled. */
export function trialPending(appHome: string): string | null {
  return readText(appPaths(appHome).pendingUpdate);
}

/** The new version started: settle it and delete every version but current and previous. */
export function trialPassed(appHome: string): void {
  const p = appPaths(appHome);
  fs.rmSync(p.pendingUpdate, { force: true });
  const cur = currentVersion(appHome);
  if (!cur) return;
  const keep = new Set([cur, readText(p.previous)]);
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(p.versions);
  } catch {
    return;
  }
  for (const e of entries) {
    if (keep.has(e)) continue;
    // A version still in use (Windows will not delete a running node.exe) is left for the next pass.
    try {
      fs.rmSync(path.join(p.versions, e), { recursive: true, force: true });
    } catch {}
  }
}

/** The new version did not start: never offer it again and point current back at previous. */
export function trialFailed(appHome: string, platform: NodeJS.Platform): void {
  const p = appPaths(appHome, platform);
  const v = trialPending(appHome) ?? currentVersion(appHome);
  const prev = readText(p.previous);
  const old = readJson(p.updateFile);
  writeUpdate(appHome, { failed: v, ...(old?.latest === v ? { latest: null } : {}), ...(prev ? { current: prev } : {}) });
  if (prev && fs.existsSync(path.join(p.versions, prev))) pointCurrent(appHome, path.join(p.versions, prev), platform);
  fs.rmSync(p.pendingUpdate, { force: true });
}

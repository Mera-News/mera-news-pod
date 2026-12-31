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
import { appPaths, newsServerNeed, pointCurrent } from '../../../web/src/app-home';

const REPO = 'Mera-News/mera-news-pod';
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
  /** The news server the offered release brings, when it is not the one this version runs. */
  newsServer: { id: string; bytes: number } | null;
}

export interface UpdateOptions {
  appHome: string;
  version: string;
  platform: NodeJS.Platform;
  fetchImpl: typeof fetch;
  base?: string;
  arch?: string;
  /** The archive's size, once the release says it, and its bytes as they arrive. */
  onSize?: (bytes: number) => void;
  onBytes?: (n: number) => void;
}

interface Release {
  tag_name?: unknown;
  assets?: { name?: unknown; browser_download_url?: unknown; size?: unknown }[];
}

/** The release asset for this computer: mera-news-<v>-<darwin-arm64|darwin-x64|linux-x64|win-x64>.<tar.gz|zip>. */
export function assetName(v: string, platform: NodeJS.Platform, arch: string = process.arch): string {
  return platform === 'win32' ? `mera-news-${v}-win-${arch}.zip` : `mera-news-${v}-${platform}-${arch}.tar.gz`;
}

/** The release asset that holds only the news server `id`, built for darwin-arm64, linux-x64 and win-x64. */
export function newsServerAsset(id: string, platform: NodeJS.Platform, arch: string = process.arch): string {
  return platform === 'win32' ? `news-server-${id}-win-${arch}.zip` : `news-server-${id}-${platform}-${arch}.tar.gz`;
}

export function parse(v: string): number[] | null {
  const m = SEMVER.exec(v);
  return m ? m.slice(1).map(Number) : null;
}

export function newer(a: number[], b: number[]): boolean {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

const baseOf = (base?: string) => (base ?? process.env.MERA_NEWS_RELEASES_URL ?? 'https://api.github.com').replace(/\/+$/, '');

/** Why a download ended: no answer, a lost connection, what GitHub sent, the sum, or the unpacking. */
export class FetchError extends Error {
  constructor(
    public kind: 'offline' | 'cut' | 'release' | 'checksum' | 'unpack',
    message: string,
  ) {
    super(message);
  }
}

const failedAs = (kind: FetchError['kind']) => (e: unknown) => {
  throw new FetchError(kind, (e as Error).message);
};
const within = (ms: number, signal?: AbortSignal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));

async function getRelease(fetchImpl: typeof fetch, url: string, signal?: AbortSignal): Promise<Release> {
  const res = await fetchImpl(url, { headers: HEADERS, redirect: 'follow', signal: within(API_TIMEOUT_MS, signal) }).catch(failedAs('offline'));
  if (!res.ok) throw new FetchError('release', `The release check answered ${res.status}.`);
  return (await res.json().catch(failedAs('cut'))) as Release;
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

export function readText(file: string): string | null {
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
    newsServer: (old.newsServer ?? null) as UpdateFile['newsServer'],
    ...patch,
  };
  fs.mkdirSync(appHome, { recursive: true });
  writeAtomic(file, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

/**
 * What runs now, written at each start: until the next check the website and `mera-news status` would
 * otherwise name the version before, and offer the one that runs.
 */
export function noteRunning(appHome: string, v: string): void {
  const old = readJson(appPaths(appHome).updateFile);
  // With no file nothing was ever checked, and nothing may say this is the latest.
  if (!old) return;
  const latest = typeof old.latest === 'string' ? parse(old.latest) : null;
  const mine = parse(v);
  writeUpdate(appHome, { current: v, ...(latest && mine && !newer(latest, mine) ? { latest: null } : {}) });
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
  const need = newsServerNeed(appPaths(o.appHome).current);
  let newsServer: UpdateFile['newsServer'] = null;
  for (const a of offer && need ? (release.assets ?? []) : []) {
    const id = /^news-server-([0-9a-z-]{1,40}?)-(?:darwin|linux|win)-/.exec(String(a.name))?.[1];
    if (id && id !== need!.id && a.name === newsServerAsset(id, o.platform, o.arch) && typeof a.size === 'number') newsServer = { id, bytes: a.size };
  }
  return writeUpdate(o.appHome, { current: o.version, latest: offer, failed, checkedAt: new Date().toISOString(), newsServer });
}

async function download(fetchImpl: typeof fetch, url: string, base: string, file: string, signal: AbortSignal, onBytes?: (n: number) => void): Promise<void> {
  // The sums are only worth checking if they come over the same kind of link as the release answer.
  if (new URL(url).protocol !== new URL(base).protocol) throw new FetchError('release', `Refused a download over ${new URL(url).protocol}`);
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'mera-news', Accept: 'application/octet-stream' }, redirect: 'follow', signal }).catch(failedAs('offline'));
  if (!res.ok || !res.body) throw new FetchError('release', `The download answered ${res.status}.`);
  const counted = async function* (chunks: AsyncIterable<Buffer>) {
    for await (const chunk of chunks) {
      onBytes?.(chunk.length);
      yield chunk;
    }
  };
  try {
    await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), counted, fs.createWriteStream(file));
  } catch (e) {
    // A write that failed is the disk's doing; anything else stopped the bytes coming.
    if (['open', 'write', 'close'].includes((e as NodeJS.ErrnoException).syscall ?? '')) throw e;
    throw new FetchError('cut', (e as Error).message);
  }
}

async function sha256(file: string): Promise<string> {
  const h = createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}

/** A scanner on Windows, or a tar that is just being stopped, can hold a file for a moment. */
export const RM = { recursive: true, force: true, maxRetries: 5 };

/** A virus scanner on Windows holds new files for a moment, so a rename is tried for up to 5 s. */
export async function renameWhenFree(from: string, to: string): Promise<void> {
  for (let tries = 0; ; tries++) {
    try {
      return fs.renameSync(from, to);
    } catch (e) {
      if (tries >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

/** Deletes a folder of ours, renamed first, so one under its own name is always whole. What is in use stays. */
export function drop(dir: string): void {
  try {
    let at = dir;
    if (!/\.(download|partial|removing)$/.test(dir)) {
      at = `${dir}.partial`;
      fs.rmSync(at, RM);
      fs.renameSync(dir, at);
    }
    fs.rmSync(at, RM);
  } catch {
    // Not there, or held open (Windows): the next start or passed trial tries again.
  }
}

export interface AssetRequest {
  fetchImpl: typeof fetch;
  base?: string;
  platform: NodeJS.Platform;
  /** The release, such as v1.2.0, and its asset. */
  tag: string;
  name: string;
  /** Where the unpacked folder appears, only once it is complete. */
  dest: string;
  /** What the archive's VERSION file must say. */
  expect: string;
  /** Names the download in messages. */
  what: string;
  signal?: AbortSignal;
  onSize?: (bytes: number) => void;
  /** The archive's bytes as they arrive. */
  onBytes?: (n: number) => void;
  onUnpack?: () => void;
}

/** Downloads one release asset, checks its SHA-256 sum and VERSION, and unpacks it at dest. */
export async function fetchAsset(o: AssetRequest): Promise<void> {
  const dl = `${o.dest}.download`;
  const partial = `${o.dest}.partial`;
  const base = baseOf(o.base);
  const release = await getRelease(o.fetchImpl, `${base}/repos/${REPO}/releases/tags/${o.tag}`, o.signal);
  const archiveUrl = assetUrl(release, o.name);
  const sumsUrl = assetUrl(release, 'SHA256SUMS');
  if (!archiveUrl || !sumsUrl) throw new FetchError('release', `Release ${o.tag.slice(1)} has no ${o.name} or SHA256SUMS.`);
  const size = release.assets?.find((a) => a.name === o.name)?.size;
  if (typeof size === 'number') o.onSize?.(size);
  fs.rmSync(dl, RM);
  fs.rmSync(partial, RM);
  fs.mkdirSync(dl, { recursive: true });
  try {
    await download(o.fetchImpl, sumsUrl, base, path.join(dl, 'SHA256SUMS'), within(API_TIMEOUT_MS, o.signal));
    const archive = path.join(dl, o.name);
    await download(o.fetchImpl, archiveUrl, base, archive, within(DOWNLOAD_TIMEOUT_MS, o.signal), o.onBytes);
    o.onUnpack?.();
    // sha256sum lines: "<hex>  <name>", or "<hex> *<name>" in binary mode.
    const want = fs
      .readFileSync(path.join(dl, 'SHA256SUMS'), 'utf8')
      .split(/\r?\n/)
      .map((l) => /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(l.trim()))
      .find((m) => m?.[2] === o.name)?.[1]
      .toLowerCase();
    if (!want || want !== (await sha256(archive))) throw new FetchError('checksum', `The download of ${o.what} does not match its SHA-256 sum, so it was not installed.`);
    o.signal?.throwIfAborted();
    fs.mkdirSync(partial, { recursive: true });
    // Windows' own tar (bsdtar) reads the .zip; a tar earlier on PATH (Git's) may not.
    const tar = o.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    await promisify(execFile)(tar, [o.platform === 'win32' ? '-xf' : '-xzf', archive, '-C', partial], { signal: o.signal }).catch(failedAs('unpack'));
    if (readText(path.join(partial, 'VERSION')) !== o.expect) throw new FetchError('release', `The download of ${o.what} carries another VERSION, so it was not installed.`);
    o.signal?.throwIfAborted();
    fs.rmSync(o.dest, RM);
    await renameWhenFree(partial, o.dest);
  } finally {
    drop(partial);
    drop(dl);
  }
}

/** Why an update's download failed, in a sentence the website shows beside its button to try again. */
export function updateFailure(e: unknown): string {
  if ((e as NodeJS.ErrnoException).code === 'ENOSPC') return 'There is not enough free space on this computer.';
  const kind = e instanceof FetchError ? e.kind : null;
  if (kind === 'offline') return 'GitHub could not be reached. Check your internet connection.';
  if (kind === 'cut') return 'The download stopped before it finished. Check your internet connection.';
  if (kind === 'unpack') return 'The update could not be unpacked. Check that this computer has free space.';
  return 'The update could not be downloaded.';
}

/** Downloads release <v>, checks its SHA-256 sum and VERSION, and leaves it at versions/<v>. */
export async function downloadVersion(o: UpdateOptions): Promise<string> {
  const v = o.version;
  if (!parse(v) || v.startsWith('v')) throw new Error(`Not a version: ${v}`);
  const dest = path.join(appPaths(o.appHome).versions, v);
  await fetchAsset({ ...o, tag: `v${v}`, name: assetName(v, o.platform, o.arch), dest, expect: v, what: `Mera News ${v}` });
  return dest;
}

/** The version the current link points at, or null. */
export function currentVersion(appHome: string): string | null {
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
  for (const e of entries) if (!keep.has(e)) drop(path.join(p.versions, e));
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

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createSecureStore } from '../../../src/host/secure-file';

/** Mera News' own news server. A key from https://mera.news/en/api-key unlocks it. */
export const MERA_NEWS_DATA_SERVER = 'https://api.mera.news';
export const MCP_FILE = 'mcp-plugin.cjs';
export const WEB_FILE = 'web-plugin.cjs';

interface PluginEntry {
  package: string;
  config?: { port?: number };
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

export const isMcp = (p: PluginEntry) => /(^|[\\/])(mcp|mera-news-pod-mcp|mcp-plugin\.cjs)[\\/]?$/.test(p.package);
const isWeb = (p: PluginEntry) => /(^|[\\/])(web|mera-news-pod-web|web-plugin\.cjs)[\\/]?$/.test(p.package);

/**
 * The app's setting "News server address", when it holds a web address. An app hands an unset
 * setting over empty or as leftover template text, and that means "no change".
 */
export function newsServerSetting(env: NodeJS.ProcessEnv): string | undefined {
  const given = (env.MERA_NEWS_DATA_SERVER_URL ?? '').trim();
  try {
    const url = new URL(given);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? given.replace(/\/+$/, '') : undefined;
  } catch {
    return undefined;
  }
}

const isMera = (url: string | null): boolean => {
  try {
    return new URL(url ?? '').origin === MERA_NEWS_DATA_SERVER;
  } catch {
    return false;
  }
};

/** Whether the app's news key may go to `url`: it is for the app's own address, and with none for Mera News. */
export function appKeyBelongs(url: string | null, env: NodeJS.ProcessEnv): boolean {
  const app = newsServerSetting(env);
  return app && !isMera(app) ? url === app : isMera(url);
}

/**
 * The saved keys follow the address, as a change on the website moves them, so none reaches another
 * server. This puts the key in use away; the returned step, run once pod.json names `to`, brings back
 * the one saved for it. In that order a stop in between never leaves a key beside another's address.
 */
async function moveKeys(home: string, from: string | undefined, to: string): Promise<() => Promise<void>> {
  const secrets = createSecureStore(path.join(home, 'secrets.json'));
  const used = await secrets.getItemAsync('dataApiKey');
  if (used) {
    await (isMera(from ?? null) ? secrets.setItemAsync('meraApiKey', used) : secrets.setItemAsync('otherServer', JSON.stringify({ url: from, apiKey: used })));
    await secrets.deleteItemAsync('dataApiKey');
  }
  return async () => {
    let saved: string | null | undefined;
    if (isMera(to)) saved = await secrets.getItemAsync('meraApiKey');
    else {
      try {
        const other = JSON.parse((await secrets.getItemAsync('otherServer')) ?? 'null') as { url?: string; apiKey?: string } | null;
        if (other?.url === to) saved = other.apiKey;
      } catch {
        // A broken entry is no saved server.
      }
    }
    if (saved) await secrets.setItemAsync('dataApiKey', saved);
  };
}

/** Replaced whole by rename, so a power cut leaves the old file or the new one. */
function writeWhole(file: string, value: unknown) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
}

/** The app's setting "Also run the Mera News website on this computer": on unless it says no. */
export const webWanted = (env: NodeJS.ProcessEnv) => !/^(false|0|no|off)$/i.test((env.MERA_POD_WEB ?? '').trim());

/**
 * Writes pod.json on the first run: Mera News' news server (or the address in MERA_NEWS_DATA_SERVER_URL,
 * which later runs apply only when it is not the one last applied, kept as `appNewsServer`), no AI
 * service, the bundled mcp plugin on a free loopback port and, unless MERA_POD_WEB turns it off, the
 * bundled website after it. The key is never written: the app hands it over as MERA_POD_DATA_API_KEY,
 * or the person puts it in secrets.json. Later runs keep the file, move the bundled plugins' paths
 * (they change when the app updates the plugin), and add or remove the bundled website as the setting
 * says. A website file that is missing is removed from the file too, because the pod stops when a
 * plugin it names cannot be found. Returns the mcp plugin's port.
 *
 * `addWeb: false` is for serve mode, which has no app settings: it moves or keeps a website entry
 * that is there and never adds one, so a website the person turned off stays off.
 */
export async function ensureConfig(home: string, serverDir: string, env: NodeJS.ProcessEnv = process.env, { addWeb = true } = {}): Promise<number> {
  const file = path.join(home, 'pod.json');
  const mcpFile = path.join(serverDir, MCP_FILE);
  const webFile = path.join(serverDir, WEB_FILE);
  const wantWeb = webWanted(env) && fs.existsSync(webFile);
  // Before pod.json is read: from there to the write nothing waits, so no save by a running pod is lost.
  const ports = [await freePort(), await freePort()];
  const entry = (pkg: string): PluginEntry => ({ package: pkg, config: { port: ports.shift()! } });
  const news = newsServerSetting(env);
  if (!fs.existsSync(file)) {
    // The installer's link to a folder the person chose. Never made again here: the drive may only be unplugged.
    if (fs.lstatSync(home, { throwIfNoEntry: false })?.isSymbolicLink() && !fs.existsSync(home))
      throw new Error(`your data was in ${fs.readlinkSync(home)}, and that folder is gone. Put it back or connect its drive. To start over without it, delete ${home}.`);
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    const locale = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale);
    const mcp = entry(mcpFile);
    const config = {
      dataServer: { url: news ?? MERA_NEWS_DATA_SERVER },
      ...(news ? { appNewsServer: news } : {}),
      reading: { everyMinutes: 15 },
      language: locale.language,
      ...(locale.region ? { region: locale.region } : {}),
      plugins: [mcp, ...(wantWeb && addWeb ? [entry(webFile)] : [])],
    };
    writeWhole(file, config);
    const secrets = path.join(home, 'secrets.json');
    if (!fs.existsSync(secrets)) fs.writeFileSync(secrets, '{}\n', { mode: 0o600 });
    return mcp.config!.port!;
  }
  // An address the app has not handed over before is applied; the same one again leaves a later choice on the website.
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8')) as { plugins?: PluginEntry[]; dataServer?: { url?: string }; appNewsServer?: string };
  const last = read();
  const restoreKey = news && news !== last.appNewsServer && last.dataServer?.url !== news ? await moveKeys(home, last.dataServer?.url, news) : undefined;
  const config = read();
  const plugins = Array.isArray(config.plugins) ? config.plugins : [];
  const before = JSON.stringify(plugins);
  const newsChanged = news !== undefined && news !== config.appNewsServer;
  if (newsChanged) {
    config.appNewsServer = news;
    config.dataServer = { ...config.dataServer, url: news };
  }
  let mcp = plugins.find(isMcp);
  if (!mcp) {
    mcp = entry(mcpFile);
    plugins.push(mcp);
  } else if (mcp.package.endsWith(MCP_FILE)) mcp.package = mcpFile;

  // Only the bundled website is ours to add, move or remove; one the person installed stays as it is.
  const web = plugins.find(isWeb);
  const bundled = web?.package.endsWith(WEB_FILE);
  if (web && bundled && !wantWeb) plugins.splice(plugins.indexOf(web), 1);
  else if (wantWeb && (web ? bundled : addWeb)) {
    const ours = web ?? entry(webFile);
    ours.package = webFile;
    // After mcp: the plugins start in order, and the website must never hold up the tools.
    if (web && plugins.indexOf(web) < plugins.indexOf(mcp)) plugins.splice(plugins.indexOf(web), 1);
    if (!plugins.includes(ours)) plugins.splice(plugins.indexOf(mcp) + 1, 0, ours);
  }
  if (newsChanged || JSON.stringify(plugins) !== before) {
    config.plugins = plugins;
    writeWhole(file, config);
    await restoreKey?.();
  }
  return mcp.config?.port ?? 8787;
}

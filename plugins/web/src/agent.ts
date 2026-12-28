// What an AI app needs to reach the assistant tools: the command to run, the local address and, on
// request, the token. The token is only ever answered to a POST, so it never sits in an address.
import fs from 'node:fs';
import path from 'node:path';
import { agentCommand, appHome, installed } from './app-home';
import { readPrivate } from './link';
import { NewsError } from './news';

export const MCPB_URL = 'https://github.com/Mera-News/mera-news-pod-plugins/releases/latest/download/mera-news.mcpb';

/** The mcp plugin's port from pod.json (its own default when the entry names none), or null when it is not listed. */
function mcpPort(home: string): number | null {
  try {
    const plugins = (JSON.parse(fs.readFileSync(path.join(home, 'pod.json'), 'utf8')) as { plugins?: { package?: unknown; config?: { port?: unknown } }[] }).plugins;
    // The same names the bundle's config recognises: the package, its folder or the bundled file.
    const entry = (Array.isArray(plugins) ? plugins : []).find((p) => typeof p?.package === 'string' && /(^|[\\/])(mcp|mera-news-pod-mcp|mcp-plugin\.cjs)[\\/]?$/.test(p.package));
    if (!entry) return null;
    const port = entry.config?.port === undefined ? 8787 : entry.config.port;
    return typeof port === 'number' && Number.isInteger(port) && port > 0 && port < 65536 ? port : null;
  } catch {
    return null;
  }
}

export function createAgent(dataDir: string) {
  const home = path.resolve(dataDir, '..', '..', '..');
  const reads: Record<string, () => Promise<unknown>> = {
    '/api/agent/': async () => {
      const cmd = installed(appHome()) ? agentCommand(appHome()) : null;
      const port = mcpPort(home);
      return { command: cmd?.command ?? null, args: cmd?.args ?? [], platform: process.platform, mcpUrl: port ? `http://127.0.0.1:${port}/mcp` : null, mcpb: MCPB_URL };
    },
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/agent/token/'() {
      try {
        const token = readPrivate(path.join(home, 'data', 'plugins', 'mcp', 'token'));
        if (token) return { token };
      } catch {
        // falls through to the plain answer
      }
      throw new NewsError('no_token', 'Start Mera News once with its assistant tools, then try again.', 'Open Mera News, then come back here.');
    },
  };
  return { reads, writes };
}

// AI agents on this computer that Mera News can add itself to, each with that agent's own command.
// Only a fixed program with fixed arguments runs, without a shell, and only when the person asks.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

interface AgentApp {
  bin: string;
  args: string[];
}

// The site names each one by the same id (site/lib/agent-lines.ts).
const APPS: Record<string, AgentApp> = {
  'claude-code': { bin: 'claude', args: ['mcp', 'add', '--scope', 'user', 'mera-news', '--'] },
  codex: { bin: 'codex', args: ['mcp', 'add', 'mera-news', '--'] },
  gemini: { bin: 'gemini', args: ['mcp', 'add', '--scope', 'user', 'mera-news'] },
};

const TIMEOUT_MS = 30_000;

/** PATH, then where these are usually installed: a pod started at login has a short PATH. */
function folders(home: string, env: NodeJS.ProcessEnv): string[] {
  const usual = [path.join(home, '.local', 'bin'), path.join(home, '.claude', 'local'), '/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.npm-global', 'bin')];
  return [...(env.PATH ?? env.Path ?? '').split(path.delimiter), ...(process.platform === 'win32' ? usual.slice(0, 1) : usual)].filter((d) => path.isAbsolute(d));
}

/** The copy inside an editor's extension, for a person who never installed the command. The newest one wins. */
function inEditor(home: string, file: string): string[] {
  const root = path.join(home, '.vscode', 'extensions');
  try {
    return fs
      .readdirSync(root)
      .filter((d) => d.startsWith('anthropic.claude-code-'))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .map((d) => path.join(root, d, 'resources', 'native-binary', file));
  } catch {
    return [];
  }
}

function runnable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function find(id: string, home: string, env: NodeJS.ProcessEnv): string | null {
  // shortcut: on Windows only .exe files are found, since a .cmd needs a shell; Settings has the line to paste for the rest.
  const file = process.platform === 'win32' ? `${APPS[id].bin}.exe` : APPS[id].bin;
  const files = folders(home, env).map((d) => path.join(d, file));
  return [...files, ...(id === 'claude-code' ? inEditor(home, file) : [])].find(runnable) ?? null;
}

/** The ids of the agents found. */
export function agentApps(home = os.homedir(), env = process.env): string[] {
  return Object.keys(APPS).filter((id) => find(id, home, env));
}

/** Adds Mera News to an agent; false when that agent is not here or its command failed. */
export async function connectAgent(id: string, server: { command: string; args: string[] }, home = os.homedir(), env = process.env): Promise<boolean> {
  const bin = Object.hasOwn(APPS, id) ? find(id, home, env) : null;
  if (!bin) return false;
  // Some of these are scripts that look for node on the PATH.
  const childEnv: NodeJS.ProcessEnv = { ...env, PATH: [path.dirname(bin), ...folders(home, env)].join(path.delimiter) };
  delete childEnv.NODE_OPTIONS;
  return new Promise((resolve) => {
    const child = execFile(bin, [...APPS[id].args, server.command, ...server.args], { cwd: home, env: childEnv, timeout: TIMEOUT_MS, killSignal: 'SIGKILL', windowsHide: true }, (error, stdout, stderr) =>
      // Added before is as good as added now.
      resolve(!error || /already (exists|configured)/i.test(`${stdout}${stderr}`)),
    );
    child.stdin?.end();
  });
}

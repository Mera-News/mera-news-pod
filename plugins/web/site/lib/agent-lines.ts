// The only site file that names AI apps: one setup line per app, built from the command the pod reports.
import { t } from './i18n';

export type Shell = 'posix' | 'powershell';
export interface AgentLine {
  id: string;
  name: string;
  kind: 'command' | 'json' | 'download';
  text: string;
  /** Where the text goes, when it is not a command to run. */
  hint?: string;
}

/**
 * One argument as a single word: no expansion happens inside either shell's single quotes.
 * PowerShell also ends a single-quoted word at the typographic quotes U+2018 to U+201B, so each is doubled too.
 */
export function quote(s: string, shell: Shell): string {
  return shell === 'powershell' ? `'${s.replace(/['‘’‚‛]/g, '$&$&')}'` : `'${s.replaceAll("'", "'\\''")}'`;
}

/** The agents Mera News can connect by itself, by the pod's ids. */
export const CONNECTABLE: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI' };

/** `command` is null when Mera News was not installed with its one command; only the lines that need no command remain. */
export function agentLines(
  cmd: { command: string; args: string[] } | null,
  platform: string,
  urls: { mcpb: string; mcpUrl: string | null },
): AgentLine[] {
  const desktop: AgentLine = { id: 'desktop', name: 'Claude Desktop', kind: 'download', text: urls.mcpb, hint: t('web.settings.apps.downloadHint', { name: 'Claude Desktop' }) };
  const other: AgentLine = {
    id: 'other',
    name: t('web.settings.apps.other'),
    kind: 'command',
    text: `${urls.mcpUrl ?? 'http://127.0.0.1:<port>/mcp'}\nAuthorization: Bearer <token>`,
    hint: t('web.settings.apps.otherHint'),
  };
  if (!cmd) return [desktop, other];
  const { command, args } = cmd;
  const L = [command, ...args].map((a) => quote(a, platform === 'win32' ? 'powershell' : 'posix')).join(' ');
  return [
    desktop,
    { id: 'claude-code', name: 'Claude Code', kind: 'command', text: `claude mcp add --scope user mera-news -- ${L}` },
    { id: 'codex', name: 'Codex', kind: 'command', text: `codex mcp add mera-news -- ${L}` },
    { id: 'gemini', name: 'Gemini CLI', kind: 'command', text: `gemini mcp add --scope user mera-news ${L}` },
    {
      id: 'cursor',
      name: 'Cursor',
      kind: 'json',
      text: JSON.stringify({ mcpServers: { 'mera-news': { command, args } } }, null, 2),
      hint: t('web.settings.apps.cursorHint', { file: platform === 'win32' ? '%USERPROFILE%\\.cursor\\mcp.json' : '~/.cursor/mcp.json' }),
    },
    other,
  ];
}

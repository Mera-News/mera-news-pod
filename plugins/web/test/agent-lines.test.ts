import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { agentLines, CONNECTABLE } from '../site/lib/agent-lines';

const urls = { mcpb: 'https://example.test/x.mcpb', mcpUrl: 'http://127.0.0.1:1/mcp' };
const line = (cmd: { command: string; args: string[] }, platform: string, id: string) => agentLines(cmd, platform, urls).find((l) => l.id === id)!;

// A small PowerShell-style parser: PowerShell takes ' and the typographic quotes U+2018 to U+201B as
// single quotes, and two of them in a row inside a word as one.
const Q = /['\u2018\u2019\u201A\u201B]/;
const parsePs = (s: string) => {
  const words: string[] = [];
  for (let i = 0; i < s.length; i++) {
    if (!Q.test(s[i])) continue;
    let w = '';
    for (i++; i < s.length; i++) {
      if (Q.test(s[i]) && Q.test(s[i + 1] ?? '')) w += s[i++];
      else if (Q.test(s[i])) break;
      else w += s[i];
    }
    words.push(w);
  }
  return words;
};

test('a Windows command with a quote in its path round-trips', () => {
  const cmd = { command: "C:\\Users\\Ann O'Brien\\AppData\\Local\\Mera News\\current\\node\\node.exe", args: ["C:\\Users\\Ann O'Brien\\AppData\\Local\\Mera News\\current\\server\\server.cjs", 'mcp'] };
  const text = line(cmd, 'win32', 'codex').text;
  assert.deepEqual(parsePs(text.slice(text.indexOf('-- ') + 3)), [cmd.command, ...cmd.args]);
});

test('a Windows path with a typographic apostrophe stays one word', () => {
  const cmd = { command: 'C:\\Users\\Ann O\u2019Brien\\Mera News\\node.exe', args: ['C:\\Users\\Ann O\u2018Brien\\server.cjs', 'mcp'] };
  const text = line(cmd, 'win32', 'claude-code').text;
  assert.deepEqual(parsePs(text.slice(text.indexOf('-- ') + 3)), [cmd.command, ...cmd.args]);
});

test('a POSIX command with a quote and a space round-trips through sh', { skip: process.platform === 'win32' }, () => {
  const cmd = { command: "/Users/ann o'brien/.mera-news/mera-news", args: ['mcp'] };
  const text = line(cmd, 'darwin', 'claude-code').text;
  const L = text.slice(text.indexOf('-- ') + 3);
  const out = execFileSync('/bin/sh', ['-c', 'printf "%s\\n" ' + L], { encoding: 'utf8' });
  assert.deepEqual(out.trimEnd().split('\n'), [cmd.command, ...cmd.args]);
});

test('the Cursor text is the config as JSON', () => {
  const cmd = { command: '/a b/mera-news', args: ['mcp'] };
  assert.deepEqual(JSON.parse(line(cmd, 'linux', 'cursor').text), { mcpServers: { 'mera-news': cmd } });
});

test('without a command only the lines that need none remain, and none carries a token', () => {
  const ls = agentLines(null, 'linux', urls);
  assert.deepEqual(ls.map((l) => l.id), ['desktop', 'other']);
  assert.ok(ls.every((l) => !/Bearer [^<]/.test(l.text)));
});

test('every app Mera News can connect by itself also has its line to paste', () => {
  const lines = agentLines({ command: '/a/mera-news', args: ['mcp'] }, 'linux', urls);
  for (const id of Object.keys(CONNECTABLE)) assert.equal(lines.find((l) => l.id === id)?.kind, 'command', id);
  assert.ok(lines.every((l) => l.name && (l.kind !== 'download' || l.hint)));
});

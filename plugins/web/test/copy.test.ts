import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import en from '../site/locales/app/en.json';

// Every word a page or a service asks for exists, and none of them reads as a phone's.
const WEB = path.join(__dirname, '..');
const LOCALES = path.join(WEB, 'site', 'locales', 'web');

function flatten(tree: object, prefix = '', out: Record<string, string> = {}) {
  for (const [k, v] of Object.entries(tree)) {
    if (typeof v === 'string') out[prefix + k] = v;
    else flatten(v as object, `${prefix}${k}.`, out);
  }
  return out;
}
const read = (f: string) => readFileSync(f, 'utf8');
/** The app's words with the site's own over them, as `lib/i18n` reads them. */
const words = Object.assign(flatten(en), ...readdirSync(LOCALES).map((f) => flatten(JSON.parse(read(path.join(LOCALES, f))) as object))) as Record<string, string>;
const keys = Object.keys(words).map((k) => k.replace(/_(zero|one|other)$/, ''));
const known = new Set(keys);

const sources = (...dirs: string[]) => dirs.flatMap((dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(dir, f)));
const SITE = sources(...['app', 'components', 'lib'].map((d) => path.join(WEB, 'site', d)));
const SERVICES = sources(path.join(WEB, 'src'), path.join(WEB, '..', '..', 'src'));

/** A key with `${…}` in it, with the file's own string constants put in; what is left is any word. */
function fits(template: string, file: string): boolean {
  const consts = new Map<string, string>();
  for (const m of file.matchAll(/const (\w+) = (['`])([\w.${}]+)\2;/g)) consts.set(m[1]!, consts.has(m[1]!) ? '${?}' : m[3]!);
  let at = template;
  for (let i = 0; i < 3; i++) at = at.replace(/\$\{(\w+)\}/g, (all, name: string) => consts.get(name) ?? all);
  const re = new RegExp(`^${at.split(/\$\{[^}]*\}/).map((s) => s.replace(/\./g, '\\.')).join('[\\w.-]+')}$`);
  return keys.some((k) => re.test(k));
}

test("every key the site names with t() or tx() has words", () => {
  const missing: string[] = [];
  for (const f of SITE) {
    const file = read(f);
    for (const m of file.matchAll(/(?<![\w.])tx?\(\s*'([^'\\]+)'\s*[),]/g)) if (!known.has(m[1]!)) missing.push(`${path.relative(WEB, f)}: ${m[1]}`);
    for (const m of file.matchAll(/(?<![\w.])tx?\(\s*`([^`]+)`\s*[),]/g)) if (!fits(m[1]!, file)) missing.push(`${path.relative(WEB, f)}: ${m[1]}`);
  }
  assert.deepEqual(missing, []);
});

test('every key a service sends as words exists', () => {
  const areas = new Set(keys.map((k) => k.split('.')[0]));
  const missing: string[] = [];
  let seen = 0;
  for (const f of SERVICES) {
    const file = read(f);
    for (const m of file.matchAll(/(['`])([a-zA-Z]+\.[\w.${}]+)\1/g)) {
      const key = m[2]!;
      const line = file.slice(file.lastIndexOf('\n', m.index) + 1, m.index);
      if (!areas.has(key.split('.')[0]!) || /^\s*(\/\/|\*|\/\*)/.test(line) || !/\b(key|words|say|tell|label|title|hint)\b/.test(line)) continue;
      seen++;
      if (key.includes('${') ? !fits(key, file) : !known.has(key)) missing.push(`${path.relative(WEB, f)}: ${key}`);
    }
  }
  assert.ok(seen > 30, `only ${seen} keys were found in the services`);
  assert.deepEqual(missing, []);
});

test("no word is a phone's, a device's or a touch screen's, and no dash is long", () => {
  // Words that are true on a computer too. The app's first words are cut before their phone paragraph (chat/panel).
  const ALLOWED = ['personaChat.introMessage', 'publicationPage.readingScore', 'publicationPage.readingScoreA11y', 'sheets.starters.phone', 'web.settings.notify.ntfy'];
  const bad = Object.entries(words).filter(([k, v]) => v.includes('\u2014') || (!ALLOWED.includes(k) && /\b(phones?|devices?|tap(s|ped|ping)?|click(s|ed|ing)?)\b|pull down/i.test(v)));
  assert.deepEqual(bad, []);
});

test('other companies and their apps are named in one file', () => {
  const NAMES = /\b(anthropic|claude|openai|chatgpt|codex|gemini|grok|openrouter|mistral|groq)\b/i;
  assert.deepEqual(Object.entries(words).filter(([, v]) => NAMES.test(v)), []);
  assert.deepEqual(SITE.filter((f) => !f.endsWith(path.join('lib', 'agent-lines.ts')) && NAMES.test(read(f))), []);
});

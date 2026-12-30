import { createElement, Fragment, type ReactNode } from 'react';
import app from '@/locales/app/en.json';
import article from '@/locales/web/article.json';
import chat from '@/locales/web/chat.json';
import explore from '@/locales/web/explore.json';
import feed from '@/locales/web/feed.json';
import guides from '@/locales/web/guides.json';
import library from '@/locales/web/library.json';
import newsServerScreen from '@/locales/web/news-server-screen.json';
import newsServer from '@/locales/web/news-server.json';
import profile from '@/locales/web/profile.json';
import settings from '@/locales/web/settings.json';
import setup from '@/locales/web/setup.json';
import shell from '@/locales/web/shell.json';
import start from '@/locales/web/start.json';
import stories from '@/locales/web/stories.json';
import type { Words } from './api';

export type Vars = { count?: number; [k: string]: string | number | undefined };

/** The languages the site has words for. */
export const LANGUAGES = ['en'] as const;

/** `{a: {b: 'x'}}` and `{'a.b': 'x'}` both become `a.b`. */
function flatten(tree: object, prefix = '', out: Record<string, string> = {}) {
  for (const [k, v] of Object.entries(tree)) {
    if (typeof v === 'string') out[prefix + k] = v;
    else if (v && typeof v === 'object') flatten(v, `${prefix}${k}.`, out);
  }
  return out;
}

// The app's words, then the site's own, which win.
const WORDS = Object.assign({}, ...[app, article, chat, explore, feed, guides, library, newsServer, newsServerScreen, profile, settings, setup, shell, start, stories].map((f) => flatten(f))) as Record<string, string>;

const plural = new Intl.PluralRules('en');

function find(key: string, count?: number) {
  const keys = count === undefined ? [key] : [...(count === 0 ? [`${key}_zero`] : []), `${key}_${plural.select(count)}`, `${key}_other`, key];
  const found = keys.find((k) => Object.hasOwn(WORDS, k));
  return found === undefined ? undefined : WORDS[found];
}

/** A missing key fails a test; a built page shows the key instead of breaking. */
function words(key: string, count?: number) {
  const found = find(key, count);
  if (found !== undefined) return found;
  if (process.env.NODE_ENV !== 'production') throw new Error(`No words for ${key}`);
  return key;
}

const fill = (s: string, vars?: Vars) => s.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k: string) => String(vars?.[k] ?? ''));

/** The site's words for a key: `locales/web/*.json` over `locales/app/en.json`, {{var}} filled in, _one and _other by `count`. */
export const t = (key: string, vars?: Vars): string => fill(words(key, vars?.count), vars);

/** The same with tags: `<story>{{name}}</story>` goes through `tags.story`. Tags are read before the values go in, so a value is never a tag. */
export function tx(key: string, vars: Vars, tags: Record<string, (text: string) => ReactNode>): ReactNode {
  // text, tag, inner, text, tag, inner, text
  const parts = words(key, vars.count).split(/<(\w+)>([\s\S]*?)<\/\1>/g);
  return parts.map((part, i) => {
    if (i % 3 === 1) return null;
    const text = fill(part, vars);
    const tag = i % 3 === 2 ? tags[parts[i - 1]!] : undefined;
    return createElement(Fragment, { key: i }, tag ? tag(text) : text);
  });
}

/** Words the pod picked: by key, else its text. */
export const say = (w: Words): string => (w.key && find(w.key, w.vars?.count as number | undefined) !== undefined ? t(w.key, w.vars) : (w.text ?? ''));

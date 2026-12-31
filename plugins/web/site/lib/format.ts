'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { t } from './i18n';
import { alpha3For, countryNameFor3 } from './key-request';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long ago; NaN for no date. */
const since = (iso: string | null) => (iso ? Date.now() - Date.parse(iso) : NaN);

const dayMonth = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });

/** "Just now", "5m ago", "3h ago", "2d ago", a date after 7 days. */
export function age(iso: string | null): string {
  const ms = since(iso);
  if (Number.isNaN(ms)) return '';
  if (ms < MINUTE) return t('feed.justNow');
  if (ms < HOUR) return t('feed.minutesAgo', { count: Math.floor(ms / MINUTE) });
  if (ms < DAY) return t('feed.hoursAgo', { count: Math.floor(ms / HOUR) });
  if (ms < 7 * DAY) return t('feed.daysAgo', { count: Math.floor(ms / DAY) });
  return dayMonth(new Date(iso!));
}

/** "now", "5m", "3h", "2d". */
export function shortAge(iso: string | null): string {
  const ms = since(iso);
  if (Number.isNaN(ms)) return '';
  if (ms < MINUTE) return t('web.shell.now');
  if (ms < HOUR) return t('web.shell.minutes', { count: Math.floor(ms / MINUTE) });
  if (ms < DAY) return t('web.shell.hours', { count: Math.floor(ms / HOUR) });
  return t('web.shell.days', { count: Math.floor(ms / DAY) });
}

/** "Today", "Yesterday", "28 December", by the reader's calendar day. */
export function day(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return t('common.today');
  if (d.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString()) return t('common.yesterday');
  return dayMonth(d);
}

const numbers = new Intl.NumberFormat('en');
export const number = (n: number): string => numbers.format(n);

/** With the country of its tag, for lists that hold one row for each tag: "American English" beside "British English". */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Without the country of a tag such as nl-NL: an article's row says "Dutch", not "Dutch (Netherlands)". */
export function shortLanguageName(code: string): string {
  try {
    const { language, script } = new Intl.Locale(code);
    return languageName(script ? `${language}-${script}` : language);
  } catch {
    return code;
  }
}

export const countryName = (alpha3: string): string => (alpha3 === 'GLOBAL' ? t('articleDetail.sourceCountryGlobal') : countryNameFor3(alpha3));

// The client's list (home-statement), with the short names some browsers give.
const TAKES_THE = new Set(['Netherlands', 'United States', 'United Kingdom', 'Philippines', 'United Arab Emirates', 'Bahamas', 'Gambia', 'Czech Republic', 'Maldives', 'Seychelles', 'Comoros', 'Marshall Islands', 'Solomon Islands', 'Central African Republic', 'Dominican Republic', 'Cayman Islands', 'Cook Islands', 'Faroe Islands', 'Turks and Caicos Islands', 'Turks & Caicos Islands']);
/** A country's name as it stands in a sentence: "the Netherlands". */
export const inSentence = (name: string): string => (TAKES_THE.has(name) ? `the ${name}` : name);

// The packed table lives in key-request.ts; this reads it the other way round, once.
let alpha2: Map<string, string> | undefined;
export function flag(alpha3: string): string {
  if (!alpha2) {
    alpha2 = new Map();
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const a of letters) for (const b of letters) {
      const three = alpha3For(a + b);
      if (three) alpha2.set(three, a + b);
    }
  }
  return [...(alpha2.get(alpha3) ?? '')].map((c) => String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65)).join('');
}

const clocks = new Map<number, { now: number; listeners: Set<() => void>; timer?: ReturnType<typeof setInterval> }>();
function clock(everyMs: number) {
  let c = clocks.get(everyMs);
  if (!c) clocks.set(everyMs, (c = { now: Date.now(), listeners: new Set() }));
  return c;
}

/** One shared ticking clock, every 60 s unless told. */
export function useNow(everyMs = MINUTE): number {
  const subscribe = useCallback(
    (fn: () => void) => {
      const c = clock(everyMs);
      if (!c.listeners.size) {
        c.now = Date.now();
        c.timer = setInterval(() => {
          c.now = Date.now();
          c.listeners.forEach((l) => l());
        }, everyMs);
      }
      c.listeners.add(fn);
      return () => {
        c.listeners.delete(fn);
        if (!c.listeners.size) clearInterval(c.timer);
      };
    },
    [everyMs],
  );
  return useSyncExternalStore(
    subscribe,
    () => clock(everyMs).now,
    () => 0,
  );
}

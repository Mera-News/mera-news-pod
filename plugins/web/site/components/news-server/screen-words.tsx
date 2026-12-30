// Numbers, times and sentences of the News server screen and its sign, as a reader sees them.
import type { NewsHealth } from '@/lib/api';
import { countryName, number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { intervalName } from '@/lib/news-cost';

const MB = 1_000_000;
const GB = 1_000_000_000;
const decimal = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

/** MB and GB of 1,000,000 and 1,000,000,000 bytes; one file is a whole number. */
export const size = (bytes: number): string =>
  bytes < GB ? t('web.newsServer.screen.megabytes', { n: number(Math.round(bytes / MB)) }) : t('web.newsServer.screen.gigabytes', { n: decimal.format(bytes / GB) });

const relative = new Intl.RelativeTimeFormat('en');
/** "just now", "12 minutes ago", "9 hours ago", "3 days ago". */
export function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (Number.isNaN(s)) return '';
  if (s < 60) return t('web.newsServer.screen.time.now');
  if (s < 3600) return relative.format(-Math.floor(s / 60), 'minute');
  if (s < 86_400) return relative.format(-Math.floor(s / 3600), 'hour');
  return relative.format(-Math.floor(s / 86_400), 'day');
}

/** "18 minutes", "3 hours". */
export const duration = (minutes: number): string =>
  minutes < 60 ? t('web.newsServer.screen.time.minutes', { count: Math.max(1, Math.round(minutes)) }) : t('web.newsServer.screen.time.hours', { count: Math.round(minutes / 60) });

export const took = (seconds: number): string =>
  seconds < 60 ? t('web.newsServer.screen.time.seconds', { count: seconds }) : t('web.newsServer.screen.time.shortMinutes', { count: Math.round(seconds / 60) });

/** "every 30 minutes", "every hour", "only when you ask", in the menu's own words. */
export const every = (minutes: number | null): string => (minutes === null ? t('web.newsServer.screen.asked') : t('web.newsServer.screen.every', { x: intervalName(minutes) }));

export const clock = (at: string | Date): string => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** How a news server elsewhere is named in a sentence; `start`: as its first word. */
export const serverName = (health: Pick<NewsHealth, 'kind' | 'host'>, start = false): string =>
  health.kind === 'mera' ? t(start ? 'web.newsServer.sign.meraStart' : 'web.newsServer.sign.mera') : health.host;

export function problemText(health: Pick<NewsHealth, 'kind' | 'host' | 'read'>, { code, vars }: NewsHealth['problems'][number]): string {
  const n = (key: string) => Number(vars[key] ?? 0);
  const at = String(vars.at ?? '');
  if (code === 'late') return t('web.newsServer.sign.lastFetch', { ago: ago(at) });
  if (code === 'stale') return t('web.newsServer.sign.stale', { name: serverName(health), ago: ago(at) });
  if (code === 'not_read') return t(health.read?.paused ? 'web.newsServer.sign.paused' : at ? 'web.newsServer.sign.notRead' : 'web.newsServer.sign.notReadYet', { ago: ago(at) });
  return t(`web.newsServer.sign.problem.${code}`, {
    name: serverName(health, true),
    time: at && clock(at),
    free: size(n('free')),
    perDay: size(n('perDay')),
    took: duration(n('seconds') / 60),
    between: duration(n('minutes')),
    failed: number(n('failed')),
    total: number(n('total')),
    days: n('days'),
    version: String(vars.version ?? ''),
    size: size(n('bytes')),
    ...(code === 'some_failed' && { count: n('failed') }),
  });
}

export const publicationHref = (f: { publisherId: string | null; name: string | null; url: string; countryCode: string | null }): string =>
  `/explore/?${new URLSearchParams(f.publisherId ? { publication: f.publisherId } : { name: f.name || f.url, ...(f.countryCode && { country: f.countryCode }) })}`;

export const country = (alpha3: string | null): string => (alpha3 ? countryName(alpha3) : '');

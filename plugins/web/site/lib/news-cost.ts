// What a news server on this computer costs the reader, in words, from measured points.
import type { NewsServerView } from './api';
import { number } from './format';
import { t } from './i18n';

export type CostView = Pick<NewsServerView, 'bytes' | 'diskBytes' | 'modelBytes' | 'dataBytes' | 'state'>;

/** Every line as the reader sees it, "about" included. null: nothing to say. */
export interface Cost {
  firstNews: string;
  /** When all of the first fetch is in. */
  firstAll: string | null;
  eachFetch: string;
  internet: string;
  disk: string;
  diskGrows: string;
  memory: string;
  /** Said when a fetch may not end before the next one is due. */
  fits: string | null;
  /** What the numbers were worked out from. */
  basis: string;
}

const k = 'web.newsServer.cost';

// [publications, low, high], measured with 20 to 100 publications and worked out above that.
type Points = [n: number, low: number, high: number][];
const FIRST_S: Points = [[20, 10, 25], [100, 40, 70], [500, 210, 350], [7149, 3000, 3000]];
const LATER_S: Points = [[20, 5, 5], [100, 20, 20], [500, 120, 120], [7149, 1500, 1500]];
const NEWS_MB: Points = [[20, 5, 18], [100, 24, 55], [500, 120, 275], [7149, 1800, 1800]];
const MONTH_MB: Points = [[20, 100, 200], [100, 300, 800], [500, 1500, 4000], [7149, 20000, 20000]];
const LATER_MB: Points = [[20, 1.3, 3.7], [40, 3, 7.2], [60, 5, 9.3], [100, 9, 29], [500, 45, 146], [7149, 417, 2083]];
const FIRST_MB: Points = [[20, 1.3, 4.6], [40, 3.1, 8.9], [60, 5.3, 11.8], [100, 11, 37], [500, 53, 184], [7149, 525, 2650]];
const MODEL_DISK_MB = 144;

/** Straight lines between the points, each end apart; under 20 it scales down from 20. */
function at(points: Points, n: number): [number, number] {
  const [first, low, high] = points[0]!;
  if (n <= first) return [(low * n) / first, (high * n) / first];
  let i = points.findIndex((p) => p[0] >= n);
  if (i < 0) i = points.length - 1;
  const [a, aLow, aHigh] = points[i - 1]!;
  const [b, bLow, bHigh] = points[i]!;
  const f = (n - a) / (b - a);
  return [aLow + f * (bLow - aLow), aHigh + f * (bHigh - aHigh)];
}

/** Under 10 to the nearest half, under 100 to the nearest 5, above to the nearest 10. */
const round = (v: number) => (v < 10 ? Math.round(v * 2) / 2 : v < 100 ? Math.round(v / 5) * 5 : Math.round(v / 10) * 10);

const SIZE = { from: 1000, per: 1000, small: 'mb', big: 'gb', least: 0.5 };
// Seconds up to 90, so "40 to 70 seconds" stays in one unit.
const TIME = { from: 90, per: 60, small: 'seconds', big: 'minutes', least: 1 };
type Scale = typeof SIZE;

const part = (v: number, s: Scale) => (round(v) < s.from ? { n: Math.max(round(v), s.least), unit: s.small } : { n: round(v / s.per), unit: s.big });
const unit = (p: { n: number; unit: string }) => t(`${k}.${p.unit}`, { count: p.n, n: number(p.n) });

/** "60 to 180 MB"; the upper end alone when the two differ by less than a quarter. */
function span([low, high]: [number, number], s: Scale): string {
  const b = part(high, s);
  if (high <= 0 || (high - low) / high < 0.25) return unit(b);
  const a = part(low, s);
  if (a.unit === b.unit && a.n === b.n) return unit(b);
  return t(`${k}.range`, { a: a.unit === b.unit ? number(a.n) : unit(a), b: unit(b) });
}

const about = (x: string, orMore = false) => t(orMore ? `${k}.aboutMore` : `${k}.about`, { x });

/** "30 minutes", "hour", "3 hours", "day": after "every". */
export function intervalName(minutes: number): string {
  if (minutes === 60) return t(`${k}.hour`);
  if (minutes === 1440) return t(`${k}.day`);
  return minutes % 60 === 0 ? t(`${k}.hours`, { n: number(minutes / 60) }) : t(`${k}.minutesEvery`, { n: number(minutes) });
}

/** "Every 30 minutes", "Only when you ask". */
export const everyLabel = (minutes: number | null): string => (minutes === null ? t(`${k}.askLabel`) : t(`${k}.everyLabel`, { x: intervalName(minutes) }));

/** A day's internet, or one fetch's when only asked. A longer wait brings more of each list again. */
function internetRange(n: number, everyMinutes: number | null): string {
  const later = at(LATER_MB, n);
  const first = at(FIRST_MB, n);
  if (everyMinutes === null) return span([later[0], first[1]], SIZE);
  const times = 1440 / everyMinutes;
  return span([later[0] * times, (everyMinutes > 30 ? first[1] : later[1]) * times], SIZE);
}

/** `everyMinutes` null: only when asked. */
export function costOf(publications: number, everyMinutes: number | null, view: CostView): Cost {
  const n = publications;
  const rough = n > 500;
  const modelHere = view.modelBytes !== null && view.dataBytes >= view.modelBytes;
  const news = modelHere ? t(`${k}.fewSeconds`) : t(`${k}.firstNews`);
  const [later] = at(LATER_S, n);
  const took = about(span([later, later], TIME), rough);
  const busy = everyMinutes === null ? 0 : later / (everyMinutes * 60);
  return {
    firstNews: view.state === 'downloaded' ? news : t(`${k}.afterProgram`, { x: news }),
    firstAll: t(rough ? `${k}.allLaterMore` : `${k}.allLater`, { x: span(at(FIRST_S, n), TIME) }),
    eachFetch:
      everyMinutes === null ? t(`${k}.onlyAsked`) : busy < 0.25 ? t(`${k}.rests`, { x: took }) : busy <= 0.5 ? t(`${k}.busy`, { x: took, every: intervalName(everyMinutes) }) : t(`${k}.hardly`, { x: took }),
    internet: t(everyMinutes === null ? `${k}.eachTime` : `${k}.aDay`, { x: internetRange(n, everyMinutes) }),
    disk: view.diskBytes === null ? '' : about(unit(part(view.diskBytes / 1e6 + MODEL_DISK_MB + at(NEWS_MB, n)[1], SIZE))),
    diskGrows: t(`${k}.grows`, { x: span(at(MONTH_MB, n), SIZE) }),
    memory: t(n <= 100 ? `${k}.memory` : `${k}.notMeasured`),
    fits: busy >= 1 ? t(`${k}.fitsNot`) : busy >= 0.5 ? t(`${k}.fitsMaybe`) : null,
    basis: t(n <= 100 ? `${k}.basis` : `${k}.basisFar`),
  };
}

/** The two worst numbers of the whole list, on its own choice. */
export function allLine(all: number, everyMinutes: number | null): string {
  const [later] = at(LATER_S, all);
  return t(everyMinutes === null ? `${k}.allLineAsk` : `${k}.allLine`, { time: span([later, later], TIME), internet: internetRange(all, everyMinutes) });
}

/** One file's size in whole MB. */
export const megabytes = (bytes: number) => Math.round(bytes / 1e6);
/** A sum of sizes, rounded to 10, so no two screens disagree. */
export const aboutMegabytes = (bytes: number) => Math.round(bytes / 1e7) * 10;

export interface Lighter {
  id: 'only20' | 'mera' | 'ownMachine';
  label: string;
  /** What it changes, at the end of its row. */
  effect: string;
}
/** What the reader can do to make it lighter. `country` is the name for "Only 20 from ...". */
export function lighter(choice: { publications: number; everyMinutes: number | null; country: string | null }, view: CostView): Lighter[] {
  const out: Lighter[] = [];
  if (choice.country && choice.publications > 20) out.push({ id: 'only20', label: t(`${k}.only20`, { country: choice.country }), effect: costOf(20, choice.everyMinutes, view).internet });
  out.push({ id: 'mera', label: t(`${k}.useMera`), effect: t(`${k}.nothingHere`) });
  if (choice.publications > 500) out.push({ id: 'ownMachine', label: t(`${k}.ownMachine`), effect: t(`${k}.thisRests`) });
  return out;
}

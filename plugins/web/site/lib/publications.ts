// The publications a news server on this computer can fetch, and which of them are chosen. A row is
// named by its position in `PublicationList.rows`.
import type { PublicationList } from './api';
import { countryName, languageName } from './format';
import { alpha3For } from './key-request';

export interface PublicationSet {
  kind: 'country' | 'language';
  /** Alpha-3, or the language code. */
  code: string;
  name: string;
  /** Rows in the order of the list. */
  rows: number[];
}

/** The three choices of "Which publications should it fetch?", all kept while the reader looks at another. */
export interface Selection {
  way: 'twenty' | 'myself' | 'all';
  /** `twenty`: 20 of each of these. */
  sets: { kind: 'country' | 'language'; code: string }[];
  /** `myself`: the rows ticked. */
  rows: ReadonlySet<number>;
  /** `myself`: pasted addresses, not in the list. */
  addresses: string[];
}

const made = new WeakMap<PublicationList, Partial<Record<PublicationSet['kind'], PublicationSet[]>>>();

/** By how many publications they have. */
export function sets(list: PublicationList, kind: PublicationSet['kind']): PublicationSet[] {
  const kept = made.get(list) ?? {};
  made.set(list, kept);
  if (kept[kind]) return kept[kind]!;
  const rows = new Map<string, number[]>();
  list.rows.forEach((row, i) => {
    const code = row[kind === 'country' ? 1 : 2];
    if (!code) return;
    const found = rows.get(code);
    if (found) found.push(i);
    else rows.set(code, [i]);
  });
  const name = kind === 'country' ? countryName : languageName;
  return (kept[kind] = [...rows].map(([code, r]) => ({ kind, code, name: name(code), rows: r })).sort((a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name)));
}

/** The 20 a set gives; of a language, one from each country in turn, `mine` (alpha-3) first. */
export function first20(list: PublicationList, set: PublicationSet, mine: readonly string[]): number[] {
  if (set.kind === 'country') return set.rows.slice(0, 20);
  const countries = new Map<string, number[]>();
  for (const i of set.rows) {
    const code = list.rows[i]![1];
    const found = countries.get(code);
    if (found) found.push(i);
    else countries.set(code, [i]);
  }
  const rank = (code: string) => (mine.includes(code) ? mine.indexOf(code) : mine.length);
  const turns = [...countries].sort(([a, x], [b, y]) => rank(a) - rank(b) || y.length - x.length).map(([, rows]) => rows);
  const out: number[] = [];
  for (let round = 0; out.length < Math.min(20, set.rows.length); round++) {
    for (const rows of turns) if (round < rows.length && out.length < 20) out.push(rows[round]!);
  }
  return out;
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const texts = new WeakMap<PublicationList, string[]>();

/** By name, website, country and language; case and accents do not count. */
export function find(list: PublicationList, text: string): { publications: number[]; countries: PublicationSet[]; languages: PublicationSet[] } {
  const q = plain(text.trim());
  if (!q) return { publications: [], countries: [], languages: [] };
  let rows = texts.get(list);
  if (!rows) texts.set(list, (rows = list.rows.map((r) => `${plain(r[0])}\n${plain(r[4])}`)));
  return {
    publications: rows.flatMap((r, i) => (r.includes(q) ? [i] : [])),
    countries: sets(list, 'country').filter((s) => plain(s.name).includes(q)),
    languages: sets(list, 'language').filter((s) => plain(s.name).includes(q)),
  };
}

/** The alpha-3 countries the browser's languages name by region (`nl-NL`). */
export function regions(languages: readonly string[]): string[] {
  return languages.flatMap((l) => {
    const region = /[-_]([A-Za-z]{2})(?:[-_]|$)/.exec(l)?.[1]?.toUpperCase();
    return (region && alpha3For(region)) || [];
  });
}

/** What `twenty` starts with: the reader's countries, else their language, else English. */
export function suggested(list: PublicationList, countries: readonly string[] /* alpha-3 */, languages: readonly string[] /* navigator.languages */): Selection['sets'] {
  const here = new Set(sets(list, 'country').map((s) => s.code));
  const mine = [...new Set(countries)].filter((c) => here.has(c)).slice(0, 3);
  if (mine.length) return mine.map((code) => ({ kind: 'country', code }));
  const region = regions(languages).find((c) => here.has(c));
  if (region) return [{ kind: 'country', code: region }];
  const spoken = new Set(sets(list, 'language').map((s) => s.code));
  const code = languages.map((l) => l.split(/[-_]/)[0]!.toLowerCase()).find((c) => spoken.has(c));
  return [{ kind: 'language', code: code ?? 'en' }];
}

/** The rows a selection stands for now, each once. Its size with `addresses` is the number the cost is for. */
export function chosenRows(list: PublicationList, selection: Selection, mine: readonly string[]): ReadonlySet<number> {
  if (selection.way === 'all') return new Set(list.rows.keys());
  if (selection.way === 'myself') return new Set([...selection.rows].filter((i) => i >= 0 && i < list.rows.length));
  return new Set(
    selection.sets.flatMap(({ kind, code }) => {
      const set = sets(list, kind).find((s) => s.code === code);
      return set ? first20(list, set, mine) : [];
    }),
  );
}

/** How many publications the selection stands for, pasted addresses included. */
export const countOf = (list: PublicationList, selection: Selection, mine: readonly string[]): number =>
  chosenRows(list, selection, mine).size + (selection.way === 'myself' ? selection.addresses.length : 0);

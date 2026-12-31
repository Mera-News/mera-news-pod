// What Explore and its add field decide in the browser. The tabs, the matches and their ranking come from the pod.
import type { ExploreAdd, FoundPlaces, FoundPublications } from '@/lib/api';

/** The tab the address names, by position. */
export function tabAt(param: string | null, count: number): number {
  const n = Number(param ?? 0);
  return Number.isInteger(n) && n > 0 ? Math.max(0, Math.min(n, count - 1)) : 0;
}

/** Where the open tab stands once the list changed. A removed one gives way to what took its place. */
export function positionAfter(before: string[], after: string[], open: number): number {
  const at = after.indexOf(before[open]!);
  return at >= 0 ? at : Math.max(0, Math.min(open, after.length - 1));
}

export function moved(ids: string[], id: string, to: number): string[] {
  if (!ids.includes(id)) return ids;
  const rest = ids.filter((other) => other !== id);
  rest.splice(Math.max(0, to), 0, id);
  return rest;
}

/** One arrow press in a list; -1 is nothing chosen. */
export const stepped = (at: number, by: number, count: number) => (count ? Math.max(0, Math.min(count - 1, at + by)) : -1);

export function joined<T extends { id: string }>(before: T[], next: T[]): T[] {
  return [...new Map([...before, ...next].map((a) => [a.id, a])).values()];
}

const ALIKE: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ı: 'i', ß: 's', æ: 'ae' };
/** One letter for another, so a place in the name is a place in the typed words: no accents, lower case. */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[øłđıßæ]/g, (c) => ALIKE[c]!);

export interface MatchRow {
  key: string;
  name: string;
  /** Region and country under a town, the country beside a publication. */
  detail: string;
  flag?: string;
  /** The position of the tab that is already there. */
  open: number | null;
  body: ExploreAdd;
}

export const placeRows = (found: FoundPlaces): MatchRow[] => [
  ...found.countries.map((c): MatchRow => ({ key: `c:${c.alpha2}`, name: c.name, detail: '', flag: c.flag, open: c.open, body: { kind: 'country', alpha2: c.alpha2 } })),
  ...found.towns.map((p): MatchRow => ({
    key: `t:${p.place.countryCode}|${p.place.region}|${p.place.normalized}`,
    name: p.name,
    detail: [p.region, p.country].filter(Boolean).join(', '),
    open: p.open,
    body: { kind: 'place', place: p.place },
  })),
];

export const publicationRows = (found: FoundPublications): MatchRow[] =>
  found.publications.map((p) => ({
    key: p.publisherId,
    name: p.name,
    detail: p.countryName ?? '',
    open: p.open,
    body: { kind: 'publication', publisherId: p.publisherId, name: p.name, country: p.country },
  }));

/** The answers to earlier letters that the newer ones still fit, shown until the new answer lands. */
export const stillFits = (rows: MatchRow[], typed: string) => rows.filter((r) => plain(r.name).includes(plain(typed.trim())));

/** The one match named in full: all that Return takes by itself. */
export function namedIn(rows: MatchRow[], typed: string): MatchRow | null {
  const hits = rows.filter((r) => plain(r.name) === plain(typed.trim()));
  return hits.length === 1 ? hits[0]! : null;
}

/** Return with no row chosen: a name typed in full is taken and an empty field closes. Typed words are never thrown away. */
export const onReturn = (rows: MatchRow[], typed: string): MatchRow | 'close' | null => namedIn(rows, typed) ?? (!rows.length && !typed.trim() ? 'close' : null);

/** The add field's own words: its label, and what it says when the typed words find nothing (`own`: the news server on this computer). */
export const fieldWords = (places: boolean, own: boolean, typed: string) => ({
  label: !places ? 'explore.findPublication' : own ? 'web.explore.countryField' : 'explore.setup.field',
  none: !typed.trim() ? null : !places ? 'subscriptions.searchNoResults' : own ? 'web.explore.countriesOnly' : 'onboarding.v2.country.townNoMatch',
});

/** A name as [before, typed part, after]. */
export function bolded(name: string, typed: string): [string, string, string] {
  const word = plain(typed.trim());
  const whole = name.normalize('NFC');
  const letters = Array.from(whole);
  // Where each letter of the name starts in its plain form.
  let flat = '';
  const starts = letters.map((c) => {
    const at = flat.length;
    flat += plain(c);
    return at;
  });
  const at = word ? flat.indexOf(word) : -1;
  if (at < 0) return [name, '', ''];
  const from = starts.filter((s) => s < at).length;
  const to = starts.filter((s) => s < at + word.length).length;
  return [letters.slice(0, from).join(''), letters.slice(from, to).join(''), letters.slice(to).join('')];
}

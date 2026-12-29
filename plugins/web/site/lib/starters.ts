// The starter sets setup offers: their names, and which of the few hundred are on screen.
import { alpha3For, countryNameFor3 } from './key-request';
import { languageName } from './news';

export interface StarterSet {
  selector: string;
  kind: string;
  code: string;
  publications: number;
}

export const setName = (s: StarterSet) => (s.kind !== 'country' ? languageName(s.code) : s.code === 'GLOBAL' ? 'World' : countryNameFor3(s.code));

const SHORT = 12;

/**
 * The matches of a search, or every set, or a short list: the browser's own languages and countries,
 * then those most publications are in (`sets` comes in that order). A chosen set stays in sight.
 */
export function shownSets(given: StarterSet[], o: { query: string; all: boolean; locales: readonly string[]; chosen: string[] }): StarterSet[] {
  // A code the browser has no name for would show as bare capitals; its feeds are in their country's set.
  const sets = given.filter((s) => setName(s) !== s.code.toUpperCase());
  const query = o.query.trim().toLowerCase();
  if (query) return sets.filter((s) => setName(s).toLowerCase().includes(query));
  if (o.all) return sets;
  const mine = o.locales.flatMap((tag) => {
    const [language, ...rest] = tag.split('-');
    const region = rest.find((r) => /^[A-Z]{2}$/.test(r));
    return [`language:${language!.toLowerCase()}`, `country:${region && alpha3For(region)}`];
  });
  const short = [...new Set([...mine.flatMap((selector) => sets.find((s) => s.selector === selector) ?? []), ...sets])].slice(0, SHORT);
  return [...short, ...sets.filter((s) => o.chosen.includes(s.selector) && !short.includes(s))];
}

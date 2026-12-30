// The Stories page's pure rules, from the Mera News app's tracked-stories/merge-timeline.ts and
// onboarding/flow/use-follow-rows.ts. Nothing here reads the clock, the words or the pod.
import type { ArticleView, StoryFilter, StoryIdea, StoryKeepFor, StoryPage } from '@/lib/api';

export type StoryEntry = StoryPage['entries'][number];

/** At most one of each, as the app's filter sheet. */
export interface FilterPick {
  country: string | null;
  language: string | null;
  publication: string | null;
}
export const NO_PICK: FilterPick = { country: null, language: null, publication: null };

/** `count`: the stories the list shows with it chosen. */
export interface FilterOption {
  value: string;
  count: number;
  /** A publication's country, for its flag. */
  country?: string;
}

/** One code per language ('iw' and 'he' are the same); '' for none. */
export function languageOf(code: string): string {
  if (!code || code === 'und') return '';
  try {
    return Intl.getCanonicalLocales(code)[0]!.split('-')[0]!;
  } catch {
    return code.toLowerCase();
  }
}

const published = (a: ArticleView) => (a.publishedAt ? Date.parse(a.publishedAt) : 0);

/** The stories a filter keeps (ONE copy has everything chosen, and is then shown) and what each list can offer. */
export function filterTimeline(entries: StoryEntry[], { country, language, publication }: FilterPick) {
  const countries = new Map<string, FilterOption>();
  const languages = new Map<string, FilterOption>();
  const publications = new Map<string, FilterOption>();
  const add = (into: Map<string, FilterOption>, seen: Set<string>, value: string, of?: string) => {
    if (seen.has(value)) return; // one story, however many copies
    seen.add(value);
    const option = into.get(value);
    if (option) option.count += 1;
    else into.set(value, { value, count: 1, ...(of && { country: of }) });
  };
  const shown: StoryEntry[] = [];
  for (const entry of entries) {
    const members = [entry.article, ...entry.copies];
    const [inCountries, inLanguages, inPublications] = [new Set<string>(), new Set<string>(), new Set<string>()];
    let head: ArticleView | null = null;
    for (const c of members) {
      const spoken = languageOf(c.lang);
      const countryFits = !country || c.country === country;
      const languageFits = !language || spoken === language;
      const publicationFits = !publication || c.publisher === publication;
      if (languageFits && publicationFits && c.country) add(countries, inCountries, c.country);
      if (countryFits && publicationFits && spoken) add(languages, inLanguages, spoken);
      if (countryFits && languageFits && c.publisher.trim()) add(publications, inPublications, c.publisher, c.country ?? undefined);
      if (!head && countryFits && languageFits && publicationFits) head = c;
    }
    if (head) shown.push(head === entry.article ? entry : { ...entry, article: head, copies: members.filter((c) => c !== head) });
  }
  const mostFirst = (m: Map<string, FilterOption>) => [...m.values()].sort((a, b) => b.count - a.count);
  return {
    entries: country || language || publication ? shown.sort((a, b) => published(b.article) - published(a.article)) : entries,
    countries: mostFirst(countries),
    languages: mostFirst(languages),
    publications: mostFirst(publications),
  };
}

/** The filter as an export takes it; none chosen is no filter. */
export function storyFilter({ country, language, publication }: FilterPick): StoryFilter | undefined {
  if (!country && !language && !publication) return undefined;
  const list = (v: string | null) => (v ? [v] : []);
  return { countries: list(country), languages: list(language), publications: list(publication) };
}

export type TimelineRow =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'card'; key: string; entry: StoryEntry }
  | { kind: 'gap'; key: string; from: string; to: string };

/** Newest first: a heading over each day, and each gap just before the first story published before it ended. */
export function buildRows(entries: StoryEntry[], gaps: readonly { from: string; to: string }[], dayLabel: (iso: string) => string): TimelineRow[] {
  const pending = [...gaps].sort((a, b) => Date.parse(b.to) - Date.parse(a.to));
  const rows: TimelineRow[] = [];
  const gap = (g: { from: string; to: string }) => rows.push({ kind: 'gap', key: `gap ${g.from} ${g.to}`, ...g });
  let last = '';
  for (const entry of entries) {
    const at = published(entry.article);
    // A story with no date places no heading and no gap.
    if (at) {
      while (pending.length && Date.parse(pending[0]!.to) > at) gap(pending.shift()!);
      const label = dayLabel(entry.article.publishedAt!);
      if (label !== last) rows.push({ kind: 'day', key: `day ${entry.article.id}`, label: (last = label) });
    }
    rows.push({ kind: 'card', key: entry.article.id, entry });
  }
  pending.forEach(gap);
  return rows;
}

/** A follow is 1 to 80 characters: the pod's limit. */
export const MAX_FOLLOW = 80;
const MATCH_MIN = 3;
const MAX_ROWS = 8;

/** A story can be one or two characters ("F1"), but never a single Latin letter. */
export const followable = (text: string) => !!text && !/^\p{Script=Latin}$/u.test(text);
/** Whether these words ask for matches: from 3 characters, fewer only once handed in with Return. */
export const asksFor = (text: string, handed: string | null) => followable(text) && (text.length >= MATCH_MIN || handed === text);
export const isShort = (text: string) => text.length < MATCH_MIN;

export interface FollowRow extends StoryIdea {
  fromMera: boolean;
}
const plain = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** The reader's own words first, at once; Mera's join under them. One with the same words takes their place. */
export function followRows(text: string, options: readonly (StoryIdea & { own?: true })[]): FollowRow[] {
  const mera = options.filter((o) => !o.own).map((o) => ({ label: o.label, search: o.search, fromMera: true }));
  const same = mera.findIndex((o) => plain(o.label) === plain(text));
  const top = same < 0 ? { label: text, search: text, fromMera: false } : mera.splice(same, 1)[0]!;
  return [top, ...mera].slice(0, MAX_ROWS);
}

const KEEP: StoryKeepFor[] = ['2d', '1w', '1m', 'always'];
/** A shorter keep deletes older articles, so it asks first. */
export const isShorter = (next: StoryKeepFor, than: StoryKeepFor) => KEEP.indexOf(next) < KEEP.indexOf(than);

export const dayMonth = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
};

// The pure part of Explore's tabs from the Mera News app: which countries, regions, towns and
// publications have a tab, and the publications' own stored list. Errors here carry no name.
import { client } from '../client';
import { readPref, writePref } from '../prefs';
import { serial } from '../serial';
import { level, readTagged } from './tagged-sources';

export interface Place {
  countryCode: string;
  region: string | null;
  city: string;
  normalized: string;
}

export const places = () =>
  client<{
    explorePlaceId(place: Place): string;
    getBrowsePlaces(): Promise<Place[]>;
    addBrowsePlace(place: Place): Promise<void>;
    removeBrowsePlace(id: string): Promise<void>;
    isCountryItself(place: Place): boolean;
    isRegion(place: Place): boolean;
    regionOf(place: Place): Place | null;
  }>('explore/browse-places');
const scopes = () =>
  client<{
    alpha2ToAlpha3(alpha2: string): string | null;
    electPrimaryCountry(locations: { countryCode: string }[], device: null, own: string | null): { countryCodeAlpha3?: string } | null;
    deriveExploreScopes(locations: { countryCode: string }[], device: null, browse: string[], own: string | null): { id: string; kind: string; label: string; flagEmoji: string; countryCodeAlpha2?: string; countryCodeAlpha3?: string }[];
  }>('explore/scopes');

export const foldedName = (name: string) => places().explorePlaceId({ countryCode: '', region: null, city: '', normalized: name });

/** A bare code ("60", "ENG") is not a province's name. */
export const namedRegion = (region: string | null | undefined) => (region && !/^[A-Z0-9]{1,4}$/.test(region) ? region : null);

/** The tab of a town's region; null without a name, with a bare code, the country's own name, or England
 *  (the news server refuses it: it holds nearly all British towns). */
export function regionTab(town: Place): Place | null {
  if (town.countryCode === 'GB' && foldedName(town.region ?? '') === foldedName('England')) return null;
  const region = namedRegion(town.region) && places().regionOf(town);
  return region && !places().isCountryItself({ ...region, normalized: region.region! }) ? region : null;
}

/** The name on a place's tab. A region says so where a town of its name has a tab too. */
export function placeName(place: Place, listed: readonly Place[]): string {
  if (!places().isRegion(place)) return place.city;
  const name = place.region ?? '';
  const twin = listed.some((o) => o.countryCode === place.countryCode && foldedName(o.city) === foldedName(name));
  return twin ? `${name} region` : name;
}

/** The province shown beside a found town: its name, or its bare code only to tell two towns apart. */
export function shownRegion(town: Place, listed: readonly Place[]): string | null {
  const name = namedRegion(town.region);
  if (name || !town.region) return name;
  const alike = listed.some((o) => o.countryCode === town.countryCode && o.region !== town.region && !namedRegion(o.region) && foldedName(o.city) === foldedName(town.city));
  return alike ? town.region : null;
}

/** The town and region tabs. A region with no list of its own may still be stored by an earlier build. */
export const placeTabs = async () => (await places().getBrowsePlaces()).filter((p) => !places().isRegion(p) || regionTab(p));

/** Alpha-3 codes that come from the person's places: hiding, not deleting, is what removes these. */
export function placeAlpha3s(locations: { countryCode: string }[], own: string | null): string[] {
  const primary = scopes().electPrimaryCountry(locations, null, own)?.countryCodeAlpha3;
  return [...new Set([...(primary ? [primary] : []), ...locations.flatMap((l) => scopes().alpha2ToAlpha3(l.countryCode) ?? [])])];
}

/** The countries with a tab, the person's own first. The computer's region never makes one. */
export function countryPages(locations: { countryCode: string }[], own: string | null, browse: string[], suppressed: string[]) {
  const hidden = new Set(suppressed);
  return scopes()
    .deriveExploreScopes(locations, null, browse, own)
    .flatMap((s) =>
      s.kind === 'country' && s.countryCodeAlpha2 && !hidden.has(s.id)
        ? [{ id: `country:${s.countryCodeAlpha2}`, alpha2: s.countryCodeAlpha2, alpha3: s.countryCodeAlpha3!, name: s.label, flag: s.flagEmoji }]
        : [],
    );
}

// The publication tabs: their own list in the settings row `explore_publications`. No row = not filled
// yet, '[]' = the person has none. A publication's star and its tab are two things from then on.

export interface TabEntry {
  /** Null for a star whose publisher is not known yet. */
  publisherId: string | null;
  rawName: string;
  /** Alpha-3. */
  countryCode: string | null;
}

/** Null when there is no list: no row, or one that cannot be read. */
function parseEntries(raw: string | null): TabEntry[] | null {
  try {
    const list: unknown = raw === null ? null : JSON.parse(raw);
    return Array.isArray(list) ? list.filter((e): e is TabEntry => typeof e?.rawName === 'string' && (e.publisherId === null || typeof e.publisherId === 'string')) : null;
  } catch {
    return null;
  }
}

export const entryId = (e: TabEntry): string | null =>
  e.publisherId ??
  client<{ groupPrefRowsByPublication(rows: { publicationName: string; weight: number }[]): { publisherId: string | null }[] }>('database/services/publisher-source-names').groupPrefRowsByPublication([
    { publicationName: e.rawName, weight: 1 },
  ])[0].publisherId;

/** The stored list; while there is none, the one today's stars and subscriptions make. Writes nothing. */
export async function readEntries(): Promise<TabEntry[]> {
  const stored = parseEntries(await readPref('explore_publications'));
  if (stored) return stored;
  const { publications } = await readTagged();
  return publications.filter((p) => p.kind === 'boost' || p.subscribed).map((p) => ({ publisherId: p.publisherId, rawName: p.displayName, countryCode: p.countryCode }));
}

/** One tab per publisher id; an entry with no known id has no tab yet. */
export function tabEntries(entries: readonly TabEntry[]): (TabEntry & { publisherId: string })[] {
  const tabs = new Map<string, TabEntry & { publisherId: string }>();
  for (const e of entries) {
    const publisherId = entryId(e);
    if (publisherId && !tabs.has(publisherId)) tabs.set(publisherId, { ...e, publisherId });
  }
  return [...tabs.values()];
}

const save = (entries: readonly TabEntry[]) => writePref('explore_publications', JSON.stringify(entries));
const queued = <T>(job: () => Promise<T>) => serial('explore_publications', job);

/** Fills the list once. Call before any star or subscription changes: the list is made from them.
 *  An entry kept by name takes its id once that is known. */
export const ensurePublicationTabs = () =>
  queued(async () => {
    const entries = await readEntries();
    const known = entries.map((e) => (e.publisherId ? e : { ...e, publisherId: entryId(e) }));
    if (parseEntries(await readPref('explore_publications')) === null || known.some((e, i) => e.publisherId !== entries[i].publisherId)) await save(known);
  });

export const addPublicationTab = (tab: TabEntry & { publisherId: string }) =>
  queued(async () => {
    const entries = await readEntries();
    if (entries.some((e) => entryId(e) === tab.publisherId)) return save(entries);
    // A name kept without an id is this publication: it takes the id and keeps its place.
    const { normalizePrefName } = level();
    const at = entries.findIndex((e) => !entryId(e) && normalizePrefName(e.rawName) === normalizePrefName(tab.rawName));
    await save(at < 0 ? [...entries, tab] : entries.map((e, i) => (i === at ? tab : e)));
  });

export const removePublicationTab = (publisherId: string) =>
  queued(async () => {
    await save((await readEntries()).filter((e) => entryId(e) !== publisherId));
  });

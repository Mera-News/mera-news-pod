// Explore and Search: the tabs the Mera News app would show, their lists, the add field and search by
// words. Towns and search words are private: no log line or error message holds one.
import type { ArticleView, ExploreList, ExploreTab, ExploreTabs, PodServices, Side } from '../plugin-api';
import { publicationLists, viewContext, viewOfNews, type NewsRow } from './article-view';
import type { AreaDeps } from './area';
import { client } from './client';
import { PodError } from './ledger';
import {
  addPublicationTab,
  countryPages,
  placeAlpha3s,
  placeName,
  places,
  placeTabs,
  namedRegion,
  readEntries,
  regionTab,
  removePublicationTab,
  shownRegion,
  tabEntries,
  type Place,
} from './ported/explore-pages';
import { followWithTab } from './ported/follow-publication';
import { GET_NEWS_PUBLISHERS, SEARCH_PUBLISHERS } from './onboarding-docs';
import { applyPageOrder, parsePageOrder, withSideOrder } from './ported/page-order';
import { idsAndNames, level, readTagged } from './ported/tagged-sources';
import { readPref, writePref } from './prefs';
import { serial } from './serial';
import { hold } from './undo';

const HEADLINES = 10;
const ARTICLES = 20;
// The newest-articles list marks its cursors, so a next page never goes to the headlines instead.
const NEWEST = 'newest:';
const FILL_PAGE = 300;
/** The country's publishers are asked for on every letter typed; the list hardly changes. */
const FILL_MS = 10 * 60_000;

type ListArgs = { first: number; after: string | null; order?: 'NEWEST' | 'TOP_HEADLINES' };
type Articles = { articles: NewsRow[]; pageInfo: { endCursor?: string | null; hasNextPage?: boolean }; orderApplied?: boolean };
type Headline = { article: NewsRow; publisherCount?: number | null; stableClusterId?: string | null };

const locations = () => client<{ getAll(): Promise<{ countryCode: string }[]>; readOwnCountry(): Promise<string | null> }>('database/services/location-service');
const browse = () => client<{ getBrowseCountries(): Promise<string[]>; addBrowseCountry(alpha2: string): Promise<unknown>; removeBrowseCountry(alpha2: string): Promise<unknown> }>('explore/browse-countries');
const suppressed = () => client<{ getSuppressedScopeIds(): Promise<string[]>; addSuppressedScopeId(id: string): Promise<unknown>; removeSuppressedScopeId(id: string): Promise<unknown> }>('explore/suppressed-scopes');
const toAlpha3 = (alpha2: string) => client<{ alpha2ToAlpha3(a: string): string | null }>('explore/scopes').alpha2ToAlpha3(alpha2);
const countries = () => client<{ getCountryName(alpha3: string): string; getFlagEmoji(alpha3: string): string }>('algorithms/country-utils');
const language = () => client<{ useAppLanguageStore: { getState(): { appLanguage: string } } }>('stores/app-language-store').useAppLanguageStore.getState().appLanguage;
const articles = () =>
  client<{
    ArticleService: {
      getWorldHeadlines(country: string, o: object): Promise<{ headlines: Headline[]; pageInfo: Articles['pageInfo'] }>;
      getArticlesForCountry(country: string, o: ListArgs): Promise<Articles>;
      getArticlesForPublisher(publisherId: string, o: ListArgs): Promise<Articles>;
      getArticlesForPlace(place: Place, o: ListArgs): Promise<Articles>;
      getArticlesForTopicsByIds(ids: string[]): Promise<{ articles: (NewsRow & { language_code?: string | null; publication_name?: string | null; country_code?: string | null })[] }>;
    };
  }>('article-service').ArticleService;

const countryName = (alpha3: string | null | undefined) => (alpha3 ? countries().getCountryName(alpha3) : null);
const gone = () => new PodError('not_found', 'That tab is not there.', 'reload the page');
const unreachable = () => new PodError('search_failed', 'Search is unavailable right now.', 'try again in a minute');
const nextCursor = (p: Articles['pageInfo']) => (p.hasNextPage && p.endCursor ? p.endCursor : null);

/** Both sides' tabs, in the stored order, favourite publications first. Writes nothing. */
async function tabs(): Promise<ExploreTabs> {
  const [rows, own, added, hidden, towns, entries, stored, tagged] = await Promise.all([
    locations().getAll(),
    locations().readOwnCountry(),
    browse().getBrowseCountries(),
    suppressed().getSuppressedScopeIds(),
    placeTabs(),
    readEntries(),
    readPref('nav_order_world'),
    readTagged(),
  ]);
  const { explorePlaceId, isRegion } = places();
  const { normalizePrefName } = level();
  const { knownSourceNamesForPublisher } = client<{ knownSourceNamesForPublisher(id: string): string[] | null }>('database/services/publisher-source-names');
  const favourites = idsAndNames(tagged.publications.filter((p) => p.kind === 'boost' || p.subscribed));
  const world: ExploreTab = { id: 'world', kind: 'world', label: 'World', full: 'World', flag: '🌍', removable: false };
  const all: ExploreTab[] = [
    world,
    ...countryPages(rows.map((r) => ({ countryCode: r.countryCode })), own, added, hidden).map((c): ExploreTab => ({ id: c.id, kind: 'country', label: c.name, full: c.name, flag: c.flag, removable: true })),
    ...towns.map((p): ExploreTab => {
      const alpha3 = toAlpha3(p.countryCode);
      return {
        id: explorePlaceId(p),
        kind: isRegion(p) ? 'region' : 'town',
        label: placeName(p, towns),
        full: [p.city || p.region, p.city ? shownRegion(p, towns) : null, countryName(alpha3)].filter(Boolean).join(', '),
        flag: alpha3 ? countries().getFlagEmoji(alpha3) : '',
        removable: true,
      };
    }),
    ...tabEntries(entries).map((e): ExploreTab => {
      const country = countryName(e.countryCode);
      return {
        id: `pub:${e.publisherId}`,
        kind: 'publication',
        label: e.rawName,
        full: country ? `${e.rawName}, ${country}` : e.rawName,
        ...(e.countryCode ? { flag: countries().getFlagEmoji(e.countryCode) } : {}),
        removable: true,
        publisherId: e.publisherId,
        starred: favourites.has(e.publisherId) || [e.rawName, ...(knownSourceNamesForPublisher(e.publisherId) ?? [])].some((n) => favourites.has(normalizePrefName(n))),
      };
    }),
  ];
  const byId = new Map(all.map((t) => [t.id, t]));
  const ordered = applyPageOrder(parsePageOrder(stored), [...byId.keys()]).map((id) => byId.get(id)!);
  const publications = ordered.filter((t) => t.kind === 'publication');
  return {
    places: ordered.filter((t) => t.kind !== 'publication'),
    publications: [...publications.filter((t) => t.starred), ...publications.filter((t) => !t.starred)],
  };
}

async function addCountry(alpha2: string, alpha3: string): Promise<void> {
  await browse().addBrowseCountry(alpha2);
  // A hidden place country would otherwise stay hidden behind the add.
  await suppressed().removeSuppressedScopeId(`country:${alpha3}`);
}

/** Setup's first place is the person's own country, and its town their home town. Later ones are tabs. */
async function saveSetupPlace(alpha2: string, alpha3: string, town: Place | null): Promise<void> {
  if ((await locations().getAll()).length) return;
  await client<{ saveOnboardingCountry(alpha2: string): Promise<unknown> }>('onboarding-data/answers').saveOnboardingCountry(alpha2);
  if (!town) return writePref('onboarding_home_town', null);
  const { chainStatement } = client<{ chainStatement(where: string, place: object): string }>('mera-harness/core/fact-normalise');
  const { blocFor } = client<{ blocFor(alpha2: string): string | null }>('place-service');
  const statement = chainStatement(town.city, { locality: town.city, admin1: namedRegion(town.region), countryCode: alpha2, countryName: countryName(alpha3), bloc: blocFor(alpha2) });
  await writePref('onboarding_home_town', JSON.stringify({ placeId: places().explorePlaceId(town), countryCode: alpha2, city: town.city, statement }));
}

const codes = (error: unknown): unknown[] => {
  const e = error as { errors?: { extensions?: { code?: string } }[]; graphQLErrors?: { extensions?: { code?: string } }[] };
  return (e?.errors ?? e?.graphQLErrors ?? []).map((x) => x.extensions?.code);
};

interface Publisher {
  _id: string;
  name: string;
  country_code?: string | null;
  publicationSources?: { publication_name: string; publication_type?: string | null; detected_language_code?: string | null }[];
}

export function createExplore(deps: AreaDeps): { explore: PodServices['explore']; clear?(): void; stop?(): void } {
  const own = async () => (await deps.services.newsSource.get()).kind;
  const fills = new Map<string, { at: number; list: Publisher[] }>();
  const ask = async <T>(query: string, operationName: string, variables: object): Promise<T | null> => {
    const reply = (await deps.services.news.graphql({ query, operationName, variables }).catch(() => null)) as { data?: T; errors?: unknown[] } | null;
    return reply && !reply.errors?.length ? (reply.data ?? null) : null;
  };
  /** The publishers of a country, null when they could not be read; a failure is asked again next time. */
  async function publishersOf(country: string): Promise<Publisher[] | null> {
    const held = fills.get(country);
    if (held && Date.now() - held.at < FILL_MS) return held.list;
    const got = await ask<{ newsPublishers: { newsPublishers: Publisher[] } }>(GET_NEWS_PUBLISHERS, 'GetNewsPublishers', { countryCode: country, first: FILL_PAGE });
    if (!got) return null;
    fills.set(country, { at: Date.now(), list: got.newsPublishers.newsPublishers });
    return got.newsPublishers.newsPublishers;
  }

  async function list(q: { id: string; sort: 'headlines' | 'latest'; after: string | null }): Promise<ExploreList> {
    const [c, source] = await Promise.all([viewContext(deps.hasAi()), own()]);
    const service = articles();
    const local = source === 'own';
    const view = (a: NewsRow, sources: number | null = null): ArticleView & { sources: number | null } => ({ ...viewOfNews(a, c), sources });
    const page = (got: Articles, sortable: boolean, hours: number | null, mark = ''): ExploreList => {
      const next = nextCursor(got.pageInfo);
      return { items: [...new Map(got.articles.map((a) => [a._id, a])).values()].map((a) => view(a)), cursor: next && mark + next, state: 'ok', sortable, hours };
    };
    let sortable = false;
    try {
      if (q.id.startsWith('pub:')) {
        const got = await service.getArticlesForPublisher(q.id.slice(4), { first: ARTICLES, after: q.after, order: q.sort === 'latest' ? 'NEWEST' : 'TOP_HEADLINES' });
        return page(got, !local && got.orderApplied === true, null);
      }
      if (q.id.startsWith('place:')) {
        const { explorePlaceId } = places();
        const place = (await places().getBrowsePlaces()).find((p) => explorePlaceId(p) === q.id);
        if (!place) throw gone();
        return page(await service.getArticlesForPlace(place, { first: ARTICLES, after: q.after }), false, null);
      }
      const code = q.id === 'world' ? 'GLOBAL' : toAlpha3(q.id.slice('country:'.length));
      if (!code) throw gone();
      sortable = !local && q.id !== 'world';
      const newest = async (after: string | null, hours: number | null) => page(await service.getArticlesForCountry(code, { first: ARTICLES, after, order: 'NEWEST' }), sortable, hours, NEWEST);
      if (q.after?.startsWith(NEWEST)) return await newest(q.after.slice(NEWEST.length), sortable ? 48 : null);
      // The store on this computer builds no headlines.
      if (local) return await newest(null, null);
      if (sortable && q.sort === 'latest') return await newest(q.after, 48);
      const rows = await locations().getAll();
      const got = await service.getWorldHeadlines(code, {
        ...publicationLists(c.reader),
        first: HEADLINES,
        after: q.after,
        windowHours: 24,
        language: c.reader?.appLanguageBase,
        countries: placeAlpha3s(rows.map((r) => ({ countryCode: r.countryCode })), await locations().readOwnCountry()).slice(0, 10),
      });
      // Another server may build no headline lists either.
      if (!got.headlines.length && !q.after && source === 'other') {
        sortable = false;
        return await newest(null, null);
      }
      const seen = new Set<string>();
      const items = got.headlines.flatMap((h) => {
        const keys = [h.article._id, ...(h.stableClusterId ? [`story:${h.stableClusterId}`] : [])];
        if (keys.some((k) => seen.has(k))) return [];
        keys.forEach((k) => seen.add(k));
        return [view(h.article, (h.publisherCount ?? 0) >= 2 ? h.publisherCount! : null)];
      });
      return { items, cursor: nextCursor(got.pageInfo), state: 'ok', sortable, hours: 24 };
    } catch (error) {
      if (error instanceof PodError) throw error;
      const gathering = codes(error).includes('INDEX_NOT_READY');
      if (!gathering) deps.log('warning', `an Explore list could not be read (${(error as Error)?.name})`);
      return { items: [], cursor: null, state: gathering ? 'gathering' : 'unreachable', sortable, hours: null };
    }
  }

  const explore: PodServices['explore'] = {
    tabs,
    list,

    add: (what, opts) =>
      serial('explore', async () => {
        const side: Side = what.kind === 'publication' ? 'publications' : 'places';
        let id: string;
        if (what.kind === 'publication') {
          id = `pub:${what.publisherId}`;
          const tab = { publisherId: what.publisherId, rawName: what.name, countryCode: what.country };
          if (what.star) await followWithTab(tab);
          else await addPublicationTab(tab);
        } else {
          const alpha2 = what.kind === 'country' ? what.alpha2 : what.place.countryCode;
          const alpha3 = toAlpha3(alpha2);
          if (!alpha3) throw new PodError('bad_input', 'That is not a country.', 'choose one from the list');
          const place = what.kind === 'place' ? what.place : null;
          id = place ? places().explorePlaceId(place) : `country:${alpha2}`;
          const have = (await tabs()).places.map((t) => t.id);
          if (!have.includes(id)) {
            if (!have.includes(`country:${alpha2}`)) await addCountry(alpha2, alpha3);
            if (place) {
              const region = regionTab(place);
              if (region) await places().addBrowsePlace(region);
              if (place.city) await places().addBrowsePlace(place);
            }
          }
          if (opts?.setup) await saveSetupPlace(alpha2, alpha3, place?.city ? place : null);
        }
        const now = await tabs();
        return { ...now, side, open: Math.max(0, now[side].findIndex((t) => t.id === id)) };
      }),

    remove: (side, id) =>
      serial('explore', async () => {
        const before = await tabs();
        if (!before[side].find((t) => t.id === id)?.removable) throw gone();
        const stored = parsePageOrder(await readPref('nav_order_world'));
        // A tab the stored order does not hold yet has its place only in what was shown.
        const order = stored?.includes(id) ? stored : [...new Set([...before.places, ...before.publications].map((t) => t.id).concat(stored ?? []))];
        let restore: () => Promise<unknown>;
        if (side === 'publications') {
          const entry = tabEntries(await readEntries()).find((e) => `pub:${e.publisherId}` === id)!;
          await removePublicationTab(entry.publisherId);
          restore = () => addPublicationTab(entry);
        } else if (id.startsWith('place:')) {
          const { explorePlaceId } = places();
          const place = (await placeTabs()).find((p) => explorePlaceId(p) === id)!;
          await places().removeBrowsePlace(id);
          restore = () => places().addBrowsePlace(place);
        } else {
          const alpha2 = id.slice('country:'.length);
          const alpha3 = toAlpha3(alpha2)!;
          const rows = await locations().getAll();
          const fromPlace = placeAlpha3s(rows.map((r) => ({ countryCode: r.countryCode })), await locations().readOwnCountry()).includes(alpha3);
          // A country of one of the person's places is hidden; the place stays.
          if (fromPlace) await suppressed().addSuppressedScopeId(`country:${alpha3}`);
          else await browse().removeBrowseCountry(alpha2);
          restore = () => (fromPlace ? suppressed().removeSuppressedScopeId(`country:${alpha3}`) : browse().addBrowseCountry(alpha2));
        }
        if (stored?.includes(id)) await writePref('nav_order_world', JSON.stringify(stored.filter((other) => other !== id)));
        const undo = hold(() =>
          serial('explore', async () => {
            await restore();
            // Beside its old neighbour, in today's order (it may have changed since).
            const next = [...new Set([...(parsePageOrder(await readPref('nav_order_world')) ?? []), ...order])].filter((other) => other !== id);
            const neighbour = order.slice(0, order.indexOf(id)).reverse().find((other) => next.includes(other));
            next.splice(neighbour ? next.indexOf(neighbour) + 1 : 0, 0, id);
            await writePref('nav_order_world', JSON.stringify(next));
          }),
        );
        return { ...(await tabs()), undo };
      }),

    order: (side, ids) =>
      serial('explore', async () => {
        const known = (await tabs())[side].map((t) => t.id);
        const next = [...new Set([...ids.filter((id) => known.includes(id)), ...known])];
        if (side === 'places') next.sort((a, b) => Number(b === 'world') - Number(a === 'world'));
        await writePref('nav_order_world', JSON.stringify(withSideOrder(parsePageOrder(await readPref('nav_order_world')), side, next)));
        return tabs();
      }),

    async findPlaces(text) {
      const words = text.trim();
      const towned = (await own()) !== 'own';
      if (!words) return { countries: [], towns: [], towned };
      const open = (await tabs()).places.map((t) => t.id);
      const position = (id: string) => (open.includes(id) ? open.indexOf(id) : null);
      const hits = client<{ searchSourceCountries(q: string, lang: string, limit: number): { alpha2: string; alpha3: string; name: string }[] }>('algorithms/country-search')
        .searchSourceCountries(words, language(), 5)
        .map((c) => ({ alpha2: c.alpha2, name: c.name, flag: countries().getFlagEmoji(c.alpha3), open: position(`country:${c.alpha2}`) }));
      let found: Place[] = [];
      let failed = false;
      if (towned && words.length >= 2) {
        const { searchPlaces } = client<{ searchPlaces(q: string, limit: number): Promise<{ ok: boolean; places?: Place[] }> }>('place-service');
        let timer: NodeJS.Timeout | undefined;
        const answer = await Promise.race([searchPlaces(words, 8), new Promise<{ ok: false; places?: Place[] }>((r) => (timer = setTimeout(() => r({ ok: false }), 4000)))]);
        clearTimeout(timer);
        failed = !answer.ok;
        if (failed && !hits.length) throw unreachable();
        const { explorePlaceId, isCountryItself } = places();
        const rows = (answer.places ?? []).map((p) => ({ countryCode: p.countryCode, region: p.region ?? null, city: p.city, normalized: p.normalized }));
        found = [...new Map(rows.filter((p) => !isCountryItself(p)).map((p) => [explorePlaceId(p), p])).values()].slice(0, 5);
      }
      const towns = found.map((place) => ({
        place,
        name: place.city,
        region: shownRegion(place, found),
        country: countryName(toAlpha3(place.countryCode)) ?? place.countryCode,
        open: position(places().explorePlaceId(place)),
      }));
      return { countries: hits, towns, towned, ...(failed ? { failed: true as const } : {}) };
    },

    async findPublications(text) {
      const words = text.trim();
      const [rows, ownAlpha2, tagged, shown] = await Promise.all([locations().getAll(), locations().readOwnCountry(), readTagged(), tabs()]);
      // The first country of the person's places, else of the tabs.
      const tab = shown.places.find((t) => t.kind === 'country');
      const country = placeAlpha3s(rows.map((r) => ({ countryCode: r.countryCode })), ownAlpha2)[0] ?? (tab ? toAlpha3(tab.id.slice('country:'.length)) : null);
      const { normalizePrefName, publisherPrefNames, resolvePrefLevel } = level();
      const fill = country ? await publishersOf(country) : null;
      const list = fill ?? [];
      const hits =
        words.length >= 2
          ? await ask<{ searchPublishers: { publishers: Publisher[] } }>(SEARCH_PUBLISHERS, 'SearchPublishers', { query: words, first: ARTICLES })
          : null;
      const lower = words.toLowerCase();
      let found: Publisher[];
      if (words) {
        const matches = [...list.filter((p) => p.name.toLowerCase().includes(lower)), ...(hits?.searchPublishers.publishers ?? [])];
        const seen = new Set<string>();
        found = matches.filter((p) => {
          const keys = [p._id, normalizePrefName(p.name)];
          if (keys.some((k) => seen.has(k))) return false;
          keys.forEach((k) => seen.add(k));
          return true;
        });
        if (!found.length && (words.length >= 2 ? !hits : country && !fill)) throw unreachable();
      } else {
        if (country && !fill) throw unreachable();
        // Up to 8 news and 4 government ones first (Preferred and the reader's language leading), then A to Z.
        const { baseLang } = client<{ baseLang(l: string | null | undefined): string | null }>('algorithms/geo-language-priority');
        const base = baseLang(language());
        const names = (p: Publisher) => publisherPrefNames((p.publicationSources ?? []).map((s) => s.publication_name), p.name);
        const prefs = await client<{ getActive(): Promise<Parameters<typeof resolvePrefLevel>[0]> }>('database/services/publication-preference-service').getActive();
        const rank = (p: Publisher) =>
          (resolvePrefLevel(prefs, names(p)) === 'prioritised' ? 2 : 0) + ((p.publicationSources ?? []).some((s) => baseLang(s.detected_language_code) === base) ? 1 : 0);
        const government = (p: Publisher) => ['government', 'regulator'].includes(p.publicationSources?.find((s) => s.publication_type)?.publication_type ?? '');
        const ranked = [...list].sort((a, b) => rank(b) - rank(a));
        const first = [...ranked.filter((p) => !government(p)).slice(0, 8), ...ranked.filter(government).slice(0, 4)];
        const muted = idsAndNames(tagged.publications.filter((p) => p.kind === 'mute'));
        const open = new Set(shown.publications.map((t) => t.publisherId));
        found = [...first, ...list.filter((p) => !first.includes(p)).sort((a, b) => a.name.localeCompare(b.name))].filter((p) => !open.has(p._id) && !muted.has(p._id) && !muted.has(normalizePrefName(p.name)));
      }
      const ids = shown.publications.map((t) => t.publisherId);
      return {
        publications: found.slice(0, ARTICLES).map((p) => ({
          publisherId: p._id,
          name: p.name,
          country: p.country_code ?? null,
          countryName: countryName(p.country_code),
          open: ids.includes(p._id) ? ids.indexOf(p._id) : null,
        })),
        ...(words.length >= 2 && !hits ? { failed: true as const } : {}),
      };
    },

    async search(text, after) {
      const { searchNewsPage } = client<{ searchNewsPage(q: string, after: string | null): Promise<{ ok: boolean; hits?: { _id: string }[]; nextCursor?: string | null }> }>('news-search/search-news-service');
      const got = await searchNewsPage(text, after);
      if (!got.ok) throw unreachable();
      const ids = [...new Set((got.hits ?? []).map((h) => h._id))];
      if (!ids.length) return { items: [], cursor: got.nextCursor ?? null };
      const [c, read] = await Promise.all([
        viewContext(deps.hasAi()),
        articles()
          .getArticlesForTopicsByIds(ids)
          .catch(() => {
            throw unreachable();
          }),
      ]);
      // This reply names the language and publisher differently from the lists'.
      const byId = new Map(read.articles.map((a) => [a._id, a]));
      const items = ids.flatMap((id) => {
        const a = byId.get(id);
        return a ? [viewOfNews({ ...a, original_language_code: a.language_code, publicationSource: { publication_name: a.publication_name, country_code: a.country_code } }, c)] : [];
      });
      return { items, cursor: got.nextCursor ?? null };
    },
  };

  return { explore, clear: () => fills.clear() };
}

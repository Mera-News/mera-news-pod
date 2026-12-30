// The publication page and the Publications list: what the person prefers, hides or subscribes to, with
// the Mera News app's own rows and rules. No log line or error message names a publication.
import type { PublicationChoice, PublicationRef, PublicationRow, PodServices } from '../plugin-api';
import { viewContext, viewOfNews, type NewsRow } from './article-view';
import { alpha2Of, type AreaDeps } from './area';
import { client } from './client';
import { PodError } from './ledger';
import { PUBLICATION_PROFILE, GET_NEWS_PUBLISHERS, SEARCH_PUBLISHERS } from './onboarding-docs';
import { ensurePublicationTabs } from './ported/explore-pages';
import { allPrefNames, prefActions, writeFailed, type PrefResult } from './ported/follow-publication';
import { level, prefRows, readTagged, subscriptionRows, type PrefRow, type SubscriptionRow } from './ported/tagged-sources';
import { serial } from './serial';
import { drop, hold } from './undo';

const PAGE = 20;
/** The client removes a hidden publication's stories 60 s after the hide, so its Undo ends before that. */
const HIDE_UNDO_MS = 55_000;

type NewSubscription = { publisherId: string; publisherName: string; countryCode: string | null; subscriptionUri: string | null; sourceNames: string[] };
type Publisher = { _id: string; name: string; country_code?: string | null; publicationSources?: { publication_name: string }[]; matchingSources?: { publication_name: string }[] };
interface Profile {
  newsPublisherId: string;
  name: string;
  displayName?: string | null;
  homepageUrl?: string | null;
  publicationType?: string | null;
  categories?: string[] | null;
  languages?: string[] | null;
  isOfficial?: boolean | null;
  countryCode?: string | null;
  sourceNames?: string[] | null;
  subscriptionUri?: string | null;
  readingScore?: number | null;
}
interface VisitedRow {
  articleId: string | null;
  articleUrl: string | null;
  publicationName: string | null;
  countryCode: string | null;
  titleEn: string | null;
  titleOriginal: string | null;
  languageCode: string | null;
  imageUrl: string | null;
  pubDate: number | null;
  visitedAt: number;
  visitCount: number;
}

const subscriptions = () =>
  client<{
    findByPublisherId(id: string): Promise<SubscriptionRow | null>;
    parseSourceNames(json: string | null): string[];
    upsertSubscription(input: NewSubscription): Promise<unknown>;
    cancelSubscription(rowId: string): Promise<unknown>;
    declinePublisher(input: NewSubscription): Promise<unknown>;
    hasAnsweredForPublisher(id: string): Promise<boolean>;
  }>('database/services/user-publication-subscription-service');
const sources = () =>
  client<{
    resolvePublicationPrefNames(hints: { publisherId?: string; publisherName?: string; sourceNames?: string[] }): Promise<string[]>;
    rememberPublisherSourceNames(id: string, names: string[]): void;
  }>('database/services/publisher-source-names');
const countries = () => client<{ getCountryName(alpha3: string): string; getFlagEmoji(alpha3: string): string }>('algorithms/country-utils');
const language = () => client<{ useAppLanguageStore: { getState(): { appLanguage: string } } }>('stores/app-language-store').useAppLanguageStore.getState().appLanguage;
const country = (alpha3: string) => ({ alpha3, name: countries().getCountryName(alpha3), flag: countries().getFlagEmoji(alpha3) });

const unreachable = () => new PodError('news_unavailable', 'The news server could not answer.', 'try again in a minute');
const unknown = () => new PodError('unknown_publication', 'The news server does not know this publication.', 'choose it from a search');
const web = (url: string | null | undefined) => (url && /^https?:\/\//i.test(url) ? url.slice(0, 2000) : null);

/** What one publication is to the person, read across every name it is known by. */
function rowOf(ref: PublicationRef, names: readonly string[], prefs: PrefRow[], subs: SubscriptionRow[]): PublicationRow {
  const { resolvePrefLevel, isStarInherited } = level();
  const subscribed = !!ref.publisherId && subs.some((s) => s.publisherId === ref.publisherId);
  const own = resolvePrefLevel(prefs, names);
  const inherited = own === 'none' && isStarInherited(prefs, names, ref.country);
  const about = ref.country ? country(ref.country) : null;
  return {
    publisherId: ref.publisherId,
    name: ref.name,
    country: ref.country,
    countryName: about?.name ?? null,
    flag: about?.flag ?? '',
    choice: subscribed ? 'subscribed' : own === 'muted' ? 'hidden' : own === 'prioritised' || inherited ? 'preferred' : 'none',
    canSubscribe: !!ref.publisherId,
    fromCountry: !subscribed && inherited ? (about?.name ?? null) : null,
  };
}

/** Rows for publishers the news server listed. */
async function rowsOf(publishers: readonly Publisher[]): Promise<PublicationRow[]> {
  const [prefs, subs] = await Promise.all([prefRows(), subscriptionRows()]);
  return Promise.all(
    publishers.map(async (p) => {
      const listed = p.publicationSources?.map((s) => s.publication_name);
      // A listing carries every source; a search hit only those that matched, so those are not remembered.
      if (listed?.length) sources().rememberPublisherSourceNames(p._id, listed);
      const names = await sources().resolvePublicationPrefNames({ publisherId: p._id, publisherName: p.name, sourceNames: listed ?? p.matchingSources?.map((s) => s.publication_name) });
      return rowOf({ publisherId: p._id, name: p.name, country: p.country_code ?? null }, names, prefs, subs);
    }),
  );
}

/** Refused when the preference was changed again since. */
async function takeBackPref(res: PrefResult): Promise<void> {
  if (!(await prefActions().revertSourcePrefChange(res))) throw new PodError('expired', 'Undo is no longer available.', 'make the change by hand');
}

export function createPublications(deps: AreaDeps): { publications: PodServices['publications']; clear(): void } {
  // By Undo token: what removes a hidden publication's stories at once.
  const purges = new Map<string, () => unknown>();

  async function ask<T>(query: string, operationName: string, variables: object): Promise<T> {
    const reply = (await deps.services.news.graphql({ query, operationName, variables }).catch(() => null)) as { data?: T; errors?: unknown[] } | null;
    if (!reply?.data || reply.errors?.length) throw unreachable();
    return reply.data;
  }
  const profile = async (variables: object) => (await ask<{ publicationProfile: Profile | null }>(PUBLICATION_PROFILE, 'PublicationProfile', { ...variables, language: language() })).publicationProfile;

  async function visitsOf(names: string[]): Promise<VisitedRow[]> {
    const all = await client<{ getAllVisitedArticles(): Promise<VisitedRow[]> }>('database/services/publication-visit-service').getAllVisitedArticles();
    return client<{ visitsForNames(visits: VisitedRow[], names: string[]): VisitedRow[] }>('stats/visited-publications').visitsForNames(all, names);
  }

  /** The active subscription, in a list for `rowOf`. */
  const activeSubscription = async (publisherId: string | null): Promise<SubscriptionRow[]> => {
    const row = publisherId ? await subscriptions().findByPublisherId(publisherId) : null;
    return row?.status === 'active' ? [row] : [];
  };

  async function choose(ref: PublicationRef, choice: PublicationChoice) {
    const { publisherId, name } = ref;
    if (choice === 'subscribed' && !publisherId) throw unknown();
    // Explore's tabs are filled from the stars once: fill them before a star changes.
    await ensurePublicationTabs();
    const names = await allPrefNames(publisherId, name);
    const [prefs, subs] = await Promise.all([prefRows(), activeSubscription(publisherId)]);
    const sub = subs[0];
    const before = rowOf(ref, names, prefs, subs).choice;
    if (choice === before) return { choice, undo: hold(() => undefined) };

    const own = level().resolvePrefLevel(prefs, names);
    // Subscribing keeps a star and lifts a hide.
    const target = choice === 'subscribed' ? (own === 'muted' ? 'none' : own) : choice === 'hidden' ? 'muted' : choice === 'preferred' ? 'prioritised' : 'none';
    let res: PrefResult | null = null;
    if (target !== own) {
      res = await prefActions().setSourcePrefFromUi({ kind: 'publisher', names }, target);
      if (!res.applied) {
        await prefActions().revertSourcePrefChange(res);
        throw writeFailed();
      }
    }
    const input = (row: SubscriptionRow): NewSubscription => ({
      publisherId: row.publisherId,
      publisherName: row.publisherName,
      countryCode: row.countryCode,
      subscriptionUri: row.subscriptionUri,
      sourceNames: subscriptions().parseSourceNames(row.sourceNamesJson),
    });
    let cancelled: NewSubscription | null = null;
    if (choice === 'subscribed' && !sub) {
      const uri = web((await profile({ newsPublisherId: publisherId }).catch(() => null))?.subscriptionUri);
      await subscriptions().upsertSubscription({ publisherId: publisherId!, publisherName: name, countryCode: ref.country, subscriptionUri: uri, sourceNames: names });
    } else if (choice !== 'subscribed' && sub) {
      cancelled = input(sub);
      await subscriptions().cancelSubscription(sub.id);
    }

    const takeBack = () =>
      serial('publication-choice', async () => {
        const wrote = !!(res?.changeLogIds?.length || res?.changeLogId);
        if (wrote) await takeBackPref(res!);
        const now = publisherId ? await subscriptions().findByPublisherId(publisherId) : null;
        if (choice === 'subscribed' && !sub && now?.status === 'active') await subscriptions().cancelSubscription(now.id);
        // Only a subscription still cancelled comes back: a newer answer wins.
        if (cancelled && now?.status === 'cancelled') await subscriptions().upsertSubscription(cancelled);
      });
    const commit = res?.commitPurge;
    const token: string = hold(() => (purges.delete(token), takeBack()), commit ? { ttlMs: HIDE_UNDO_MS } : {});
    if (commit) purges.set(token, commit);
    // Read again: with a preferred country, "no preference" stays preferred.
    return { choice: rowOf(ref, names, await prefRows(), await activeSubscription(publisherId)).choice, undo: token };
  }

  const publications: PodServices['publications'] = {
    async page(q) {
      const byId = 'publisherId' in q;
      // The server finds a publication by name only together with its country.
      let failed = false;
      const asked = byId ? profile({ newsPublisherId: q.publisherId }) : q.country ? profile({ name: q.name, countryCode: q.country }) : null;
      const found = await asked?.catch(() => ((failed = true), null)) ?? null;
      const [prefs, subs, tagged] = await Promise.all([prefRows(), subscriptionRows(), readTagged()]);
      const publisherId = found?.newsPublisherId ?? (byId ? q.publisherId : null);
      const mine = byId ? tagged.publications.find((p) => p.publisherId === publisherId) : undefined;
      const name = found?.name ?? (byId ? (mine?.displayName ?? '') : q.name);
      // What this computer knows still shows; a publication it has no name for cannot.
      if (failed && !name) throw unreachable();
      if (found?.sourceNames?.length) sources().rememberPublisherSourceNames(found.newsPublisherId, found.sourceNames);
      const names = await sources().resolvePublicationPrefNames({ ...(publisherId ? { publisherId } : {}), publisherName: name, sourceNames: found?.sourceNames ?? undefined });
      const row = rowOf({ publisherId, name, country: found?.countryCode ?? (byId ? (mine?.countryCode ?? null) : q.country) }, names, prefs, subs);
      const subscribeUrl = web(found?.subscriptionUri);
      const visits = await visitsOf([name, ...names]);
      return {
        ...row,
        shownName: found?.displayName?.trim() || name,
        known: !!found,
        ...(failed ? { failed: true as const } : {}),
        official: found?.isOfficial ? (found.publicationType === 'government' ? 'government' : 'agency') : null,
        homepage: web(found?.homepageUrl)?.replace(/^http:/i, 'https:') ?? null,
        languages: found?.languages ?? [],
        categories: (found?.categories ?? []).map((c) => c.replace(/_/g, ' ').replace(/^./, (l) => l.toUpperCase())),
        score: found?.readingScore ?? null,
        subscribeUrl,
        opened30: visits.reduce((n, v) => n + Math.max(1, v.visitCount), 0),
        askSubscribed: !!(row.canSubscribe && subscribeUrl && row.choice !== 'subscribed' && !(await subscriptions().hasAnsweredForPublisher(publisherId!))),
      };
    },

    async articles({ publisherId, sort, after }) {
      const { ArticleService } = client<{
        ArticleService: { getArticlesForPublisher(id: string, o: object): Promise<{ articles: NewsRow[]; pageInfo: { endCursor?: string | null; hasNextPage?: boolean }; orderApplied?: boolean }> };
      }>('article-service');
      const got = await ArticleService.getArticlesForPublisher(publisherId, { first: PAGE, after, order: sort === 'latest' ? 'NEWEST' : 'TOP_HEADLINES' }).catch(() => {
        throw unreachable();
      });
      const c = await viewContext(deps.hasAi());
      return {
        items: got.articles.map((a) => viewOfNews(a, c)),
        cursor: got.pageInfo.hasNextPage ? (got.pageInfo.endCursor ?? null) : null,
        sortable: got.orderApplied === true && (await deps.services.newsSource.get()).kind !== 'own',
      };
    },

    async history({ publisherId, name }) {
      const names = await sources().resolvePublicationPrefNames({ ...(publisherId ? { publisherId } : {}), publisherName: name });
      const [visits, c] = await Promise.all([visitsOf([name, ...names]), viewContext(deps.hasAi())]);
      return {
        visits: visits.flatMap((v) =>
          v.articleId
            ? [
                {
                  article: viewOfNews(
                    {
                      _id: v.articleId,
                      title: v.titleOriginal,
                      title_en: v.titleEn,
                      article_url: v.articleUrl,
                      image_url: v.imageUrl,
                      original_language_code: v.languageCode,
                      pubDate: v.pubDate ? new Date(v.pubDate).toISOString() : null,
                      publicationSource: { publication_name: v.publicationName, country_code: v.countryCode, newsPublisherId: publisherId },
                    },
                    c,
                  ),
                  at: new Date(v.visitedAt).toISOString(),
                },
              ]
            : [],
        ),
      };
    },

    async mine() {
      const [prefs, subs, tagged] = await Promise.all([prefRows(), subscriptionRows(), readTagged()]);
      return {
        publications: tagged.publications.map((p) => rowOf({ publisherId: p.publisherId, name: p.displayName, country: p.countryCode }, p.names, prefs, subs)),
        countries: tagged.countries.flatMap((r) => (r.scopeValue ? [country(r.scopeValue)] : [])),
      };
    },

    async find(text) {
      const words = text.trim();
      if (words.length < 2) return { countries: [], publications: [] };
      const found = client<{ searchSourceCountries(q: string, lang: string, limit: number): { alpha3: string }[] }>('algorithms/country-search')
        .searchSourceCountries(words, language(), 5)
        .map((c) => country(c.alpha3));
      const lower = words.toLowerCase();
      const [mine, hits] = await Promise.all([
        publications.mine(),
        ask<{ searchPublishers: { publishers: Publisher[] } }>(SEARCH_PUBLISHERS, 'SearchPublishers', { query: words, first: PAGE }).catch(() => null),
      ]);
      // The person's own publications first, then the server's, none twice.
      const own = mine.publications.filter((p) => p.name.toLowerCase().includes(lower));
      if (!hits && !own.length && !found.length) throw unreachable();
      const { normalizePrefName } = level();
      const seen = new Set(own.flatMap((p) => [p.publisherId, normalizePrefName(p.name)]));
      const more = (hits?.searchPublishers.publishers ?? []).filter((p) => !seen.has(p._id) && !seen.has(normalizePrefName(p.name)));
      return { countries: found, publications: [...own, ...(await rowsOf(more))] };
    },

    async ofCountry(alpha3, after) {
      const got = await ask<{ newsPublishers: { newsPublishers: Publisher[]; pageInfo: { endCursor?: string | null; hasNextPage?: boolean } } }>(GET_NEWS_PUBLISHERS, 'GetNewsPublishers', {
        countryCode: alpha3,
        first: PAGE,
        after,
      });
      const { newsPublishers, pageInfo } = got.newsPublishers;
      return { items: await rowsOf(newsPublishers), cursor: pageInfo.hasNextPage ? (pageInfo.endCursor ?? null) : null };
    },

    set: (ref, choice) => serial('publication-choice', () => choose(ref, choice)),

    async keep(token) {
      const commit = purges.get(token);
      purges.delete(token);
      drop(token);
      await commit?.();
      return { ok: true };
    },

    async notYet({ publisherId, name, country: alpha3 }) {
      if (!publisherId) throw unknown();
      const names = await sources().resolvePublicationPrefNames({ publisherId, publisherName: name });
      await subscriptions().declinePublisher({ publisherId, publisherName: name, countryCode: alpha3, subscriptionUri: null, sourceNames: names });
      return { ok: true };
    },

    dropCountry: (alpha3) =>
      serial('publication-choice', async () => {
        const row = (await readTagged()).countries.find((r) => r.scopeValue === alpha3);
        const alpha2 = alpha2Of(alpha3);
        if (!row || !alpha2) throw new PodError('not_found', 'That country is not preferred.', 'reload the page');
        const res = await prefActions().setSourcePrefFromUi({ kind: 'country', countryAlpha2: alpha2, label: row.publicationName }, 'none');
        if (!res.applied) throw writeFailed();
        return { undo: hold(() => serial('publication-choice', () => takeBackPref(res))) };
      }),
  };

  return { publications, clear: () => purges.clear() };
}

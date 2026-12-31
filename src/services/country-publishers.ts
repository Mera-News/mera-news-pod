// A country's publications, for the three places that list them.
import type { PodServices } from '../plugin-api';
import { GET_NEWS_PUBLISHERS, SEARCH_PUBLISHERS } from './onboarding-docs';

type Source = { publication_name: string; publication_type?: string | null; detected_language_code?: string | null };
export interface CountryPublisher {
  _id: string;
  name: string;
  country_code: string;
  publicationSources?: Source[];
  matchingSources?: Source[];
}
type Page = { pageInfo?: { endCursor?: string | null; hasNextPage?: boolean } };
type Reply<T> = { data?: T | null; errors?: { extensions?: { code?: string } }[] } | null;

type Search = { searchPublishers: Page & { publishers: CountryPublisher[] } };

/** The most the one-computer server gives at once. */
const SEARCH_PAGE = 100;

/**
 * null when they could not be read. The news server on this computer has no list by country and refuses
 * the question, so there they come from its search by no words, which lists every publication it holds.
 */
export async function countryPublishers(
  news: PodServices['news'],
  countryCode: string,
  first: number,
  after: string | null = null,
): Promise<{ publishers: CountryPublisher[]; cursor: string | null } | null> {
  const ask = async <T>(query: string, operationName: string, variables: object) => (await news.graphql({ query, operationName, variables }).catch(() => null)) as Reply<T>;
  const listed = await ask<{ newsPublishers: Page & { newsPublishers: CountryPublisher[] } }>(GET_NEWS_PUBLISHERS, 'GetNewsPublishers', { countryCode, first, after });
  if (listed?.data && !listed.errors?.length) {
    const { newsPublishers, pageInfo } = listed.data.newsPublishers;
    return { publishers: newsPublishers, cursor: pageInfo?.hasNextPage ? (pageInfo.endCursor ?? null) : null };
  }
  if (!listed?.errors?.some((e) => e.extensions?.code === 'NOT_IN_LOCAL_MODE')) return null;
  const all: CountryPublisher[] = [];
  // shortcut: every page is read on each call, when a server with thousands of publications runs on one computer give it a list by country.
  for (let next: string | null = null; ; ) {
    const found: Reply<Search> = await ask<Search>(SEARCH_PUBLISHERS, 'SearchPublishers', { query: '', first: SEARCH_PAGE, after: next });
    if (!found?.data || found.errors?.length) return null;
    const { publishers, pageInfo }: Search['searchPublishers'] = found.data.searchPublishers;
    all.push(...publishers.filter((p) => p.country_code === countryCode).map((p) => ({ ...p, publicationSources: p.matchingSources })));
    if (!pageInfo?.hasNextPage || !pageInfo.endCursor || pageInfo.endCursor === next) break;
    next = pageInfo.endCursor;
  }
  const from = Number(after ?? 0);
  return { publishers: all.slice(from, from + first), cursor: from + first < all.length ? String(from + first) : null };
}

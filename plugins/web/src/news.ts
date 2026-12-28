// What the website shows from Mera News: top stories, every report of a story, search, and the
// countries to choose from. Every query goes through the pod, which sends only operations the client
// allows and keeps the key. A reply carries only the fields named here, never a description or any
// other article text.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { alpha3Of, countryName, flagOf } from './countries';

type Services = Pick<PodServices, 'news' | 'display'>;

export class NewsError extends Error {
  constructor(
    public code: string,
    message: string,
    public next: string,
  ) {
    super(message);
  }
}

const ARTICLE = '_id title title_en article_url image_url pubDate original_language_code publicationSource { publication_name }';
const TOP = `query GetTopHeadlinesForCountry($countryCode: String, $first: Int, $after: String) { topHeadlinesForCountry(countryCode: $countryCode, first: $first, after: $after) { headlines { clusterSize article { ${ARTICLE} } } pageInfo { endCursor hasNextPage } } }`;
const STORY = `query GetNewsClusterForArticle($articleId: ID!, $first: Int, $after: String) { newsClusterForArticle(articleId: $articleId) { clusterSize articles(first: $first, after: $after) { articles { ${ARTICLE} } pageInfo { endCursor hasNextPage } } } }`;
const SEARCH = 'query SearchNews($query: String!, $limit: Int) { searchNews(query: $query, limit: $limit) { _id } }';
// The by-ids reply names the language and publisher differently from the other two.
const BY_IDS = 'query GetArticlesForTopicsByIds($articleIds: [ID!]!) { articlesForTopicsByIds(articleIds: $articleIds) { articles { _id title title_en article_url image_url pubDate language_code publication_name maxClusterSize } } }';
const CLUSTERS = 'query ClusterMembershipsForArticles($articleIds: [ID!]!) { clusterMembershipsForArticles(articleIds: $articleIds) { articleId clusters { clusterId stableClusterId confidence } } }';
const PROFILE = 'query PublicationProfile($name: String, $countryCode: String) { publicationProfile(name: $name, countryCode: $countryCode) { newsPublisherId name displayName countryCode languages homepageUrl subscriptionUri } }';
const BY_PUBLISHER = `query GetArticlesForPublisher($newsPublisherId: ID!, $first: Int, $after: String, $order: PublisherArticleOrder) { articlesForPublisher(newsPublisherId: $newsPublisherId, first: $first, after: $after, order: $order) { articles { ${ARTICLE} } pageInfo { endCursor hasNextPage } } }`;
const NEWEST = `query GetArticlesForCountry($countryCode: String, $first: Int, $after: String, $order: PublisherArticleOrder) { articlesForCountry(countryCode: $countryCode, first: $first, after: $after, order: $order) { articles { ${ARTICLE} } pageInfo { endCursor hasNextPage } } }`;
const COUNTRIES = 'query AllCountries { allCountries }';

/** Stories asked for per page, and reports per page of one story (the server's most). */
export const STORIES_PER_PAGE = 20;
export const REPORTS_PER_PAGE = 50;

export interface Report {
  id: string;
  title: string;
  titleEn?: string;
  link: string;
  publisher: string;
  publishedAt: string;
  language: string;
}
export interface Story extends Report {
  image?: string;
  /** How many reports of this story Mera News holds, this one included. */
  reports: number;
  /** Set when the list is the newest articles because the server holds no top headlines (the one-computer store). */
  newest?: true;
}
export interface Country {
  code: string;
  name: string;
  flag?: string;
}

interface ArticleIn {
  _id: string;
  title?: string | null;
  title_en?: string | null;
  article_url?: string | null;
  image_url?: string | null;
  pubDate?: string | null;
  original_language_code?: string | null;
  language_code?: string | null;
  publication_name?: string | null;
  publicationSource?: { publication_name?: string | null } | null;
  maxClusterSize?: number | null;
}

const KEY_NEXT = 'Paste a Mera News key (ask for one at https://mera.news/en/api-key) into the Mera News settings of your AI app, or into secrets.json if you run your own pod, then restart it. Or set News server address to a news server you run.';

async function ask<T>(services: Services, operationName: string, query: string, variables: object): Promise<T> {
  let reply: { data?: T; errors?: { extensions?: { code?: string } }[] };
  try {
    reply = (await services.news.graphql({ operationName, query, variables })) as typeof reply;
  } catch {
    reply = { errors: [{}] };
  }
  if (!reply.errors?.length && reply.data) return reply.data;
  const code = reply.errors?.[0]?.extensions?.code;
  // The server's own text never reaches the page.
  if (code === 'UNAUTHENTICATED') throw new NewsError('key_refused', 'Mera News refused the key, or no key is set.', KEY_NEXT);
  if (code === 'EDITION_CHANGED') throw new NewsError('edition_changed', 'The top stories were made again.', 'Reload the page to start again.');
  if (code === 'BAD_USER_INPUT') throw new NewsError('bad_input', 'This page of news has expired.', 'Reload the page to start again.');
  throw new NewsError('news_unavailable', 'The news server could not answer.', 'Try again in a minute.');
}

// Text from a feed is capped, and only http(s) addresses leave.
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const web = (v: unknown, scheme: RegExp) => (typeof v === 'string' && scheme.test(v) ? v.slice(0, 2000) : undefined);

function reportOut(a: ArticleIn): Report | null {
  const link = web(a.article_url, /^https?:\/\//);
  if (!link || typeof a._id !== 'string') return null;
  const title = text(a.title || a.title_en, 500);
  const titleEn = text(a.title_en, 500);
  return {
    id: a._id.slice(0, 100),
    title,
    ...(titleEn && titleEn !== title ? { titleEn } : {}),
    link,
    publisher: text(a.publicationSource?.publication_name ?? a.publication_name, 200),
    publishedAt: text(a.pubDate, 40),
    language: text(a.original_language_code || a.language_code, 12) || 'und',
  };
}

function storyOut(a: ArticleIn, reports: number): Story | null {
  const r = reportOut(a);
  if (!r) return null;
  const image = web(a.image_url, /^https:\/\//);
  return { ...r, ...(image ? { image } : {}), reports: Math.max(1, Math.floor(reports) || 1) };
}

/**
 * The top headlines and a story's reports come without English titles, so those of another
 * language get theirs by article id. A failure leaves each title in its own language.
 */
async function withEnglish<T extends Report>(services: Services, items: T[]): Promise<T[]> {
  const ids = items.filter((r) => !r.titleEn && !/^en\b/.test(r.language)).map((r) => r.id);
  if (ids.length === 0) return items;
  let english = new Map<string, string>();
  try {
    const got = await ask<{ articlesForTopicsByIds: { articles: ArticleIn[] } }>(services, 'GetArticlesForTopicsByIds', BY_IDS, { articleIds: ids });
    english = new Map(got.articlesForTopicsByIds.articles.flatMap((a) => (typeof a._id === 'string' && a.title_en ? [[a._id, text(a.title_en, 500)]] : [])));
  } catch {
    return items;
  }
  return items.map((r) => {
    const en = english.get(r.id);
    return en && en !== r.title ? { ...r, titleEn: en } : r;
  });
}

const cursorOf = (p: { endCursor?: string | null; hasNextPage?: boolean } | undefined) => (p?.hasNextPage && p.endCursor ? p.endCursor : null);

/** One page of the most reported stories, for the world (GLOBAL) or one alpha-3 country. */
export async function topStories(services: Services, country: string, after: string | null) {
  if (after?.startsWith(NEWEST_CURSOR)) return newestStories(services, country, after.slice(NEWEST_CURSOR.length));
  type Reply = { topHeadlinesForCountry: { headlines: { clusterSize?: number | null; article: ArticleIn }[]; pageInfo: { endCursor?: string | null; hasNextPage: boolean } } };
  const page = (after: string | null) => ask<Reply>(services, 'GetTopHeadlinesForCountry', TOP, { countryCode: country === 'GLOBAL' ? null : country, first: STORIES_PER_PAGE, after });
  // A cursor names its edition: when the edition was made again since, the list starts again from page 1.
  let restarted = false;
  const got = (
    await page(after).catch((e) => {
      if (!(after && e instanceof NewsError && e.code === 'edition_changed')) throw e;
      restarted = true;
      return page(null);
    })
  ).topHeadlinesForCountry;
  // The one-computer store builds no headlines: show the newest articles instead.
  if (got.headlines.length === 0 && !after) return newestStories(services, country, null);
  return {
    stories: await withEnglish(services, got.headlines.flatMap((h) => storyOut(h.article, h.clusterSize ?? 1) ?? [])),
    nextCursor: cursorOf(got.pageInfo),
    ...(restarted ? { note: 'The top stories were made again, so this list starts again from the top.' } : {}),
  };
}

// Marks a cursor of the newest-articles list, so its next page continues that list, not the headlines.
const NEWEST_CURSOR = 'newest:';

async function newestStories(services: Services, country: string, after: string | null) {
  type Newest = { articlesForCountry: { articles: ArticleIn[]; pageInfo: { endCursor?: string | null; hasNextPage: boolean } } };
  const n = (await ask<Newest>(services, 'GetArticlesForCountry', NEWEST, { countryCode: country === 'GLOBAL' ? null : country, first: STORIES_PER_PAGE, after, order: 'NEWEST' })).articlesForCountry;
  const next = cursorOf(n.pageInfo);
  return {
    stories: await withEnglish(services, n.articles.flatMap((a) => storyOut(a, 1) ?? []).map((s) => ({ ...s, newest: true as const }))),
    nextCursor: next ? NEWEST_CURSOR + next : null,
  };
}

/** One page of every report of the story an article belongs to. */
export async function storyReports(services: Services, id: string, after: string | null) {
  type Reply = { newsClusterForArticle: { clusterSize?: number | null; articles: { articles: ArticleIn[]; pageInfo: { endCursor?: string | null; hasNextPage: boolean } } } | null };
  const got = (await ask<Reply>(services, 'GetNewsClusterForArticle', STORY, { articleId: id, first: REPORTS_PER_PAGE, after })).newsClusterForArticle;
  if (!got) return { reports: [] as Report[], nextCursor: null };
  return { reports: await withEnglish(services, got.articles.articles.flatMap((a) => reportOut(a) ?? [])), nextCursor: cursorOf(got.articles.pageInfo) };
}

/** A publication's profile, found by its name as a headline shows it (and its country when known). */
export async function publication(services: Services, name: string, countryCode?: string) {
  const got = await ask<{ publicationProfile: Record<string, unknown> | null }>(services, 'PublicationProfile', PROFILE, { name, countryCode: countryCode ?? null });
  const p = got.publicationProfile;
  if (!p || typeof p.newsPublisherId !== 'string') throw new NewsError('unknown_publication', 'This publication is not in the news Mera News reads.', 'Go back to your news.');
  const langs = Array.isArray(p.languages) ? p.languages.filter((l): l is string => typeof l === 'string').slice(0, 20).map((l) => l.slice(0, 12)) : [];
  return {
    profile: {
      newsPublisherId: p.newsPublisherId.slice(0, 100),
      name: text(p.name, 200),
      displayName: text(p.displayName, 200),
      countryCode: text(p.countryCode, 3),
      languages: langs,
      homepageUrl: web(p.homepageUrl, /^https?:\/\//) ?? null,
      subscriptionUri: web(p.subscriptionUri, /^https?:\/\//) ?? null,
    },
  };
}

/** One page of a publication's newest articles. */
export async function publicationArticles(services: Services, id: string, after: string | null) {
  type Reply = { articlesForPublisher: { articles: ArticleIn[]; pageInfo: { endCursor?: string | null; hasNextPage: boolean } } };
  const got = (await ask<Reply>(services, 'GetArticlesForPublisher', BY_PUBLISHER, { newsPublisherId: id, first: 30, after, order: 'NEWEST' })).articlesForPublisher;
  return {
    articles: await withEnglish(services, got.articles.flatMap((a) => storyOut(a, 1) ?? [])),
    endCursor: got.pageInfo.endCursor ?? null,
    hasNextPage: Boolean(got.pageInfo.hasNextPage),
  };
}

/** One article as a story, for an article detail opened from a link: its image and how many reports its story has. */
export async function article(services: Services, id: string) {
  const got = await ask<{ articlesForTopicsByIds: { articles: ArticleIn[] } }>(services, 'GetArticlesForTopicsByIds', BY_IDS, { articleIds: [id] });
  const a = got.articlesForTopicsByIds.articles.find((x) => x._id === id);
  const story = a && storyOut(a, a.maxClusterSize ?? 1);
  if (!story) throw new NewsError('not_found', 'This article is no longer in Mera News.', 'Go back to your news; news older than a few days is let go.');
  return { story };
}

/**
 * Search all of Mera News by words: the server's best matches, at most 25, and reports of one story
 * shown as one. A server that cannot group leaves each match on its own.
 */
export async function search(services: Services, query: string) {
  const hits = (await ask<{ searchNews: { _id: string }[] }>(services, 'SearchNews', SEARCH, { query, limit: 25 })).searchNews.map((h) => h._id);
  if (hits.length === 0) return { stories: [] as Story[] };
  const got = await ask<{ articlesForTopicsByIds: { articles: ArticleIn[] } }>(services, 'GetArticlesForTopicsByIds', BY_IDS, { articleIds: hits });
  const byId = new Map(got.articlesForTopicsByIds.articles.map((a) => [a._id, a]));
  const found = hits.flatMap((id) => byId.get(id) ?? []);
  const storyOf = new Map<string, string>();
  try {
    type Rows = { clusterMembershipsForArticles: { articleId: string; clusters: { clusterId: string; stableClusterId?: string | null; confidence: number }[] }[] };
    const rows = (await ask<Rows>(services, 'ClusterMembershipsForArticles', CLUSTERS, { articleIds: found.map((a) => a._id) })).clusterMembershipsForArticles;
    for (const row of Array.isArray(rows) ? rows : []) {
      const best = (row.clusters ?? []).reduce<Rows['clusterMembershipsForArticles'][number]['clusters'][number] | undefined>((a, c) => (!a || c.confidence > a.confidence ? c : a), undefined);
      if (best) storyOf.set(row.articleId, String(best.stableClusterId ?? best.clusterId));
    }
  } catch {
    // no grouping: every match is its own story
  }
  // The best match of a story leads it; the others are among its reports.
  const lead = new Map<string, { a: ArticleIn; matches: number }>();
  for (const a of found) {
    const key = storyOf.get(a._id) ?? `article:${a._id}`;
    const seen = lead.get(key);
    if (seen) seen.matches += 1;
    else lead.set(key, { a, matches: 1 });
  }
  return { stories: [...lead.values()].flatMap(({ a, matches }) => storyOut(a, Math.max(matches, a.maxClusterSize ?? 1)) ?? []) };
}

// A copy of the client's `ownCountry` (the plugin imports only types): there is no marked home, so the
// newest residence fact decides (its first country place, else the place row it made), else the
// country the person typed at onboarding (a city-less row they added).
const RESIDENCE_KEY = 'location: neighborhood/area, city, and country (preserve specifics)';
function ownCountryOf(facts: Record<string, unknown>[], places: Record<string, unknown>[]): string | null {
  const time = (f: Record<string, unknown>) => (typeof f.created_at === 'number' ? f.created_at : 0);
  const residence = facts
    .filter((f) => f.questionnaire_attribute === RESIDENCE_KEY || /^\s*lives in\b/i.test(typeof f.statement === 'string' ? f.statement : ''))
    .sort((a, b) => time(b) - time(a));
  const code = (v: unknown) => (typeof v === 'string' && /^[A-Za-z]{2}$/.test(v) && alpha3Of(v) ? v.toUpperCase() : null);
  for (const f of residence) {
    let listed: unknown;
    try {
      listed = typeof f.metadata_json === 'string' ? (JSON.parse(f.metadata_json) as { places?: unknown })?.places : undefined;
    } catch {
      listed = undefined;
    }
    for (const p of Array.isArray(listed) ? listed : []) {
      const country = typeof p === 'string' ? code(p === 'UK' ? 'GB' : p.split('|')[0]) : null;
      if (country) return country;
    }
    const row = places.find((l) => l.source_fact_id === f.id && code(l.country_code));
    if (row) return code(row.country_code);
  }
  // The first one added (snapshot rows come in id order); an older family, work, travel or interest row never counts.
  const added = (l: Record<string, unknown>) => (typeof l.created_at === 'number' ? l.created_at : Number.POSITIVE_INFINITY);
  const typed = [...places]
    .sort((a, b) => added(a) - added(b))
    .find((l) => l.provenance === 'user' && !l.city && (l.role == null || l.role === 'place' || l.role === 'home') && code(l.country_code));
  return typed ? code(typed.country_code) : null;
}

/** Tables a countries read already holds, so the next snapshot sends rows for places only. */
export function createCountries(services: Services) {
  let held: Record<string, string> = {};
  return async (): Promise<{ yours: Country[]; all: Country[] }> => {
    const [snapshot, all] = await Promise.all([
      services.display.snapshot({ hashes: held }),
      ask<{ allCountries: string[] }>(services, 'AllCountries', COUNTRIES, {}),
    ]);
    held = Object.fromEntries(Object.entries(snapshot.tables).flatMap(([name, t]) => (name === 'locations' || name === 'facts' ? [] : [[name, t.hash]])));
    const now = Date.now();
    // The person's places as the app orders them: their own country first, then as added; a place that has run out is left out.
    const added = (r: Record<string, unknown>) => (typeof r.created_at === 'number' ? r.created_at : Number.POSITIVE_INFINITY);
    const rows = snapshot.tables.locations?.rows ?? [];
    const own = ownCountryOf(snapshot.tables.facts?.rows ?? [], rows);
    const isOwn = (r: Record<string, unknown>) => Number((r.country_code as string).toUpperCase() === own);
    const places = rows
      .filter((r) => typeof r.country_code === 'string' && !(typeof r.valid_until === 'number' && r.valid_until < now))
      .sort((a, b) => isOwn(b) - isOwn(a) || added(a) - added(b));
    const yours = [...new Set(places.flatMap((r) => alpha3Of(r.country_code as string) ?? []))];
    const codes = [...new Set((Array.isArray(all.allCountries) ? all.allCountries : []).filter((c) => typeof c === 'string' && /^[A-Z]{3}$/.test(c)))];
    const named = (code: string): Country => {
      const flag = flagOf(code);
      return { code, name: countryName(code), ...(flag ? { flag } : {}) };
    };
    return { yours: yours.map(named), all: codes.map(named).sort((a, b) => a.name.localeCompare(b.name, 'en')) };
  };
}

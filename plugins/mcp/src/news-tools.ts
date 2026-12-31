// The news tools: they need only a way to ask a news server and a token estimate, so the pod's own
// MCP server and the hosted one share them.
import type { StandardSchemaWithJSON, CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { badCursor, coded, decode, LIMIT_MAX, more, OLD_SERVER_NEXT, start } from './paging';
import { fit, ok, type Estimate } from './reply';
import { keepOrder, showNext, showOf } from './text';

// A list tool cursor wraps the server's own, with the query for search.
export const CURSOR_MAX = 2000;

export const newsSchemas = {
  search_news: z.object({
    query: z.string().trim().min(1).max(200),
    limit: z.number().int().min(1).max(LIMIT_MAX).default(20),
    after: z.string().min(1).max(CURSOR_MAX).optional(),
  }),
  latest_news: z.object({
    country: z.string().regex(/^[A-Z]{3}$/).optional(),
    limit: z.number().int().min(1).max(LIMIT_MAX).default(20),
    after: z.string().min(1).max(CURSOR_MAX).optional(),
  }),
  top_stories: z.object({
    country: z.string().regex(/^[A-Z]{3}$/).optional(),
    limit: z.number().int().min(1).max(LIMIT_MAX).default(20),
    after: z.string().min(1).max(CURSOR_MAX).optional(),
    story: z.string().min(1).max(100).optional(),
  }),
};

/**
 * The SDK would answer a bad argument with the validator's own text. This keeps the advertised
 * input schema but lets every call through, so the handler can answer in the plugin's error shape.
 */
export function advertise(schema: z.ZodType): StandardSchemaWithJSON {
  const std = (schema as unknown as { '~standard': Record<string, unknown> })['~standard'];
  return { '~standard': { ...std, validate: (value: unknown) => ({ value: value ?? {} }) } } as unknown as StandardSchemaWithJSON;
}

/** The next sentence every list reply ends with: how to show its stories, then any call for more. */
export const nextOf = (ordered: boolean, ...then: (string | undefined)[]) => [ordered ? keepOrder : '', showNext, ...then].filter(Boolean).join(' ');
/** The paging fields of a reply with more, with next told how to show the stories first. */
export const withNext = (ordered: boolean, paging: ReturnType<typeof more> | undefined, ...before: (string | undefined)[]) => ({
  ...(paging ? { nextCursor: paging.nextCursor, remaining: paging.remaining } : {}),
  next: nextOf(ordered, ...before, paging?.next),
});

// The paged queries keep the operation names the client allows; the old ones serve an older news server.
const SEARCH_PAGE = `query SearchNews($query: String!, $limit: Int, $after: String) { searchNewsPage(query: $query, limit: $limit, after: $after) { hits { _id } nextCursor } }`;
const SEARCH_NEWS = `query SearchNews($query: String!, $limit: Int) { searchNews(query: $query, limit: $limit) { _id } }`;
// The by-ids reply names the language and publisher differently from the country page.
const ARTICLES_BY_IDS = `query GetArticlesForTopicsByIds($articleIds: [ID!]!) { articlesForTopicsByIds(articleIds: $articleIds) { articles { _id title title_en article_url pubDate language_code publication_name } } }`;
const ARTICLE_FIELDS = `_id title title_en article_url pubDate original_language_code publicationSource { publication_name }`;
const LATEST = `query GetArticlesForCountry($countryCode: String, $first: Int, $after: String, $order: PublisherArticleOrder) { articlesForCountry(countryCode: $countryCode, first: $first, after: $after, order: $order) { articles { ${ARTICLE_FIELDS} } itemCursors pageInfo { endCursor hasNextPage } } }`;
const ARTICLES_FOR_COUNTRY = `query GetArticlesForCountry($countryCode: String, $first: Int, $after: String) { articlesForCountry(countryCode: $countryCode, first: $first, after: $after) { articles { ${ARTICLE_FIELDS} } pageInfo { endCursor hasNextPage } } }`;

interface NewsArticleIn {
  _id: string;
  title?: string | null;
  title_en?: string | null;
  article_url?: string | null;
  pubDate?: string | null;
  original_language_code?: string | null;
  language_code?: string | null;
  publication_name?: string | null;
  publicationSource?: { publication_name?: string | null } | null;
}

const TOP_PAGE = `query GetTopHeadlinesForCountry($countryCode: String, $first: Int, $after: String) { topHeadlinesForCountry(countryCode: $countryCode, first: $first, after: $after) { headlines { clusterSize publisherCount cursor article { ${ARTICLE_FIELDS} } } pageInfo { endCursor hasNextPage } } }`;
const TOP_STORIES = `query GetTopHeadlinesForCountry($countryCode: String, $first: Int, $after: String) { topHeadlinesForCountry(countryCode: $countryCode, first: $first, after: $after) { headlines { clusterSize article { ${ARTICLE_FIELDS} } } pageInfo { endCursor hasNextPage } } }`;
const STORY_REPORTS = `query GetNewsClusterForArticle($articleId: ID!, $first: Int, $after: String) { newsClusterForArticle(articleId: $articleId) { clusterSize articles(first: $first, after: $after) { articles { ${ARTICLE_FIELDS} } pageInfo { endCursor hasNextPage } } } }`;
// Asked only when a first page of top stories is empty: the one-computer store builds none, and says so here.
const SERVER_STATUS = `query NewsServerStatus { newsServerStatus { headlineEditionsBuilt } }`;
// Marks a top_stories cursor that goes on in the newest articles.
const NEWEST_CURSOR = 'newest:';
const NEWEST_SAY = "These are the newest articles from the person's own news server, not the most reported stories. Say so when you show them.";
/** Reports listed per story in one reply, when the person asks for every publisher of a story. */
const REPORTS_PER_STORY = 25;

/**
 * Items asked for in one call: about what one reply holds, so a cut wastes little. Each is also
 * held to the server's own page limits (search 100, newest 50, ids 50, memberships 500); the pod's
 * story page (1000) is above it.
 */
export const PER_REPLY = 100;
const SEARCH_MAX = 100;
const NEWEST_MAX = 50;
const BY_IDS_MAX = 50;
const MEMBERSHIPS_MAX = 500;

const CLUSTERS = `query ClusterMembershipsForArticles($articleIds: [ID!]!) { clusterMembershipsForArticles(articleIds: $articleIds) { articleId clusters { clusterId stableClusterId confidence } } }`;

// Only the named fields leave, never a description or other article text. Text from a feed is capped.
function newsOut(a: NewsArticleIn) {
  const link = a.article_url ?? '';
  if (!/^https?:\/\//.test(link)) return [];
  const title = (a.title || a.title_en || '').slice(0, 500);
  const titleEn = (a.title_en ?? '').slice(0, 500);
  return [
    {
      id: a._id,
      title,
      ...(titleEn && titleEn !== title ? { title_en: titleEn } : {}),
      link: link.slice(0, 2000),
      publisher: (a.publicationSource?.publication_name ?? a.publication_name ?? '').slice(0, 200),
      publishedAt: a.pubDate ?? '',
      language: a.original_language_code || a.language_code || 'und',
    },
  ];
}

export type Graphql = (body: unknown) => Promise<unknown>;
/** The data, or the news server's error code (`NETWORK` when it could not be reached), so a caller can branch on it. */
type Answer<T> = { data: T; code?: undefined } | { data?: undefined; code: string };

async function ask<T>(graphql: Graphql, operationName: string, query: string, variables: object): Promise<Answer<T>> {
  let reply: { data?: T; errors?: { extensions?: { code?: string } }[] } | undefined;
  try {
    reply = (await graphql({ operationName, query, variables })) as typeof reply;
  } catch {
    return { code: 'NETWORK' };
  }
  if (reply?.errors?.length || !reply?.data) return { code: String(reply?.errors?.[0]?.extensions?.code ?? 'UNKNOWN') };
  return { data: reply.data };
}

/** The codes of a news server older than a field asked for: the tool remembers it and uses its old query. */
const OLD_SERVER = new Set(['GRAPHQL_VALIDATION_FAILED', 'NOT_IN_LOCAL_MODE', 'NOT_IMPLEMENTED']);

/** What the tool tells the assistant to do when the key is refused, or the news server cannot answer. */
export interface Fixes {
  key: string;
  unavailable: string;
  /** For a key's daily limit. Left out where the server's limit may be another one. */
  limit?: string;
}

/** The data of an answer, or the error the tool answers with for its code. */
function dataOf<T>(a: Answer<T>, tool: string, withCursor: boolean, fixes: Fixes): T {
  if (a.code === undefined) return a.data;
  // A refused cursor: the data server says BAD_USER_INPUT, some servers in front of it BAD_REQUEST.
  if ((a.code === 'BAD_USER_INPUT' || a.code === 'BAD_REQUEST') && withCursor) throw badCursor(tool);
  if (a.code === 'EDITION_CHANGED') throw coded('edition_changed', 'The top stories were made again since that page.', `call ${tool} again without "after" for the new top stories; a story already shown can come again`);
  // The news server refuses a key inside an ordinary reply, so this is the one place that can name it.
  if (a.code === 'TOO_MANY_REQUESTS' && fixes.limit) throw coded('limit_reached', 'This Mera News key has made all the requests it may make today.', fixes.limit);
  if (a.code === 'UNAUTHENTICATED') throw coded('key_refused', 'The Mera News key was refused.', fixes.key);
  throw coded('news_unavailable', 'The news server could not answer.', fixes.unavailable);
}

/** A cursor made while the news server could page, used after it turned out not to. */
const cannotPage = (tool: string) => coded('cannot_page', 'This news server cannot give a next page.', `show the person what ${tool} gave so far; paging needs a newer news server`);

/** Said first in next when a top stories walk starts again because the edition was made again. */
const EDITION_RESTARTED = 'The top stories were made again since the last page, so this page starts again from the top, and a story already shown can come again.';

/**
 * The data server's search cursor (base64 JSON: asOf, from, offset) moved `back` hits earlier in the
 * same window, so a cut page goes on without starting a new window. Undefined for any other shape.
 * shortcut: reads the server's cursor shape; if it changes, a cut page falls back to reading its page again.
 */
function searchCursorBack(cursor: string, back: number): string | undefined {
  try {
    const c = JSON.parse(Buffer.from(cursor, 'base64').toString('utf8'));
    if (typeof c?.asOf !== 'string' || typeof c?.from !== 'string' || !Number.isInteger(c.offset) || c.offset - back < 0) return undefined;
    return Buffer.from(JSON.stringify({ asOf: c.asOf, from: c.from, offset: c.offset - back })).toString('base64');
  } catch {
    return undefined;
  }
}

type NewsOut = ReturnType<typeof newsOut>[number] & { story?: string };

/**
 * Each article's story, from the news server's grouping (its most confident group). One call for
 * the whole page, before the cut. A server that does not group, or fails, gives none.
 */
async function storiesOf(graphql: Graphql, ids: string[]): Promise<Map<string, string>> {
  const storyOf = new Map<string, string>();
  if (ids.length < 2) return storyOf;
  type Rows = { clusterMembershipsForArticles: { articleId: string; clusters: { clusterId: string; stableClusterId?: string | null; confidence: number }[] }[] };
  const rows = (await ask<Rows>(graphql, 'ClusterMembershipsForArticles', CLUSTERS, { articleIds: ids.slice(0, MEMBERSHIPS_MAX) })).data?.clusterMembershipsForArticles;
  if (!Array.isArray(rows)) return storyOf;
  for (const row of rows) {
    const best = (row?.clusters ?? []).reduce<(typeof row.clusters)[number] | undefined>((a, c) => (!a || c.confidence > a.confidence ? c : a), undefined);
    if (best) storyOf.set(row.articleId, String(best.stableClusterId ?? best.clusterId).slice(0, 100));
  }
  return storyOf;
}

/** A result with its place in the server's page, so a cut page continues right after the last one kept. */
type Row = { r: NewsOut; i: number };
const rowsOf = (articles: (NewsArticleIn | undefined)[]): Row[] => articles.flatMap((a, i) => (a ? newsOut(a).map((r) => ({ r, i })) : []));

export const saysCode = (e: unknown): e is { code: string; message: string; next: string } =>
  e instanceof Error && typeof (e as { code?: unknown }).code === 'string' && typeof (e as { next?: unknown }).next === 'string';

type NewsTool = keyof typeof newsSchemas;
type Register = <K extends NewsTool>(name: K, run: (input: z.output<(typeof newsSchemas)[K]>) => Promise<CallToolResult>) => void;

/**
 * Registers search_news, latest_news and top_stories. `old` holds the tools whose paged query this
 * news server refused as unknown. `lean` is for a page that draws the stories itself: each story comes
 * with its fields only, without the show line and the sentences on how to show it.
 */
export function registerNewsTools(tool: Register, { graphql, estimate, old, fixes, lean = false }: { graphql: Graphql; estimate: Estimate; old: Set<string>; fixes: Fixes; lean?: boolean }) {
  const need = <T>(a: Answer<T>, name: string, withCursor: boolean) => dataOf(a, name, withCursor, fixes);
  const shown = (...of: Parameters<typeof showOf>) => (lean ? {} : { show: showOf(...of) });
  const pagingOf = (ordered: boolean, paging: ReturnType<typeof more> | undefined, ...before: (string | undefined)[]) => {
    if (!lean) return withNext(ordered, paging, ...before);
    const next = [...before, paging?.next].filter(Boolean).join(' ');
    return { ...(paging ? { nextCursor: paging.nextCursor, remaining: paging.remaining } : {}), ...(next ? { next } : {}) };
  };

  /**
   * Gives reports of one event in a reply the same `story`, and each result its show line. Only a story
   * with two or more reports in this reply is named: a story of one tells the reader nothing. Built for
   * the results kept, so the counts are this reply's.
   */
  const withStories = (results: NewsOut[], storyOf: Map<string, string>) => {
    const size = new Map<string, number>();
    for (const r of results) if (storyOf.has(r.id)) size.set(storyOf.get(r.id)!, (size.get(storyOf.get(r.id)!) ?? 0) + 1);
    return results.map((r) => {
      const n = size.get(storyOf.get(r.id) ?? '') ?? 0;
      return { ...r, ...(n > 1 ? { story: storyOf.get(r.id)! } : {}), ...shown(r.title, r.link, r.publisher, { reports: n, titleEn: r.title_en }) };
    });
  };

  // A page of news results cut to the target; `tail` adds the paging fields for what was kept, so they
  // are measured too. `reask` gives the real cursor of a cut page after the cut, when only a second
  // call can (an older news server); the measured reply uses the page's own cursor in its place.
  const newsPage = async (rows: Row[], storyOf: Map<string, string>, tail: (kept: Row[], cut: boolean, c?: string) => object, reask?: (kept: Row[]) => Promise<string | undefined>) => {
    const make = (k: Row[], cut: boolean, c?: string) => ({ results: withStories(k.map((x) => x.r), storyOf), ...(cut ? { truncated: true } : {}), ...tail(k, cut, c) });
    const { kept, cut } = fit(rows, (k, c) => make(k, c), estimate);
    return ok(make(kept, cut, cut && reask && kept.length ? await reask(kept) : undefined), estimate);
  };

  const hydrate = async (ids: string[]) => {
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += BY_IDS_MAX) chunks.push(ids.slice(i, i + BY_IDS_MAX));
    type ByIds = { articlesForTopicsByIds: { articles: NewsArticleIn[] } };
    const got = await Promise.all(chunks.map((articleIds) => ask<ByIds>(graphql, 'GetArticlesForTopicsByIds', ARTICLES_BY_IDS, { articleIds })));
    const byId = new Map(got.flatMap((a) => need(a, 'search_news', false).articlesForTopicsByIds.articles.map((x) => [x._id, x] as const)));
    return (wanted: string[]) => rowsOf(wanted.map((id) => byId.get(id)));
  };

  // Search ranks a live store, so paging is best effort: the cursor holds the server's page and how many of its hits were shown.
  tool('search_news', async ({ query, limit, after }) => {
    const p = after ? decode('search_news', query, after) : start('search_news', query, limit);
    if (!old.has('search_news')) {
      const size = p.m ?? Math.min(p.r, PER_REPLY, SEARCH_MAX);
      type Hits = { searchNewsPage: { hits: { _id: string }[]; nextCursor?: string | null } };
      const a = await ask<Hits>(graphql, 'SearchNews', SEARCH_PAGE, { query, limit: size, after: p.c });
      if (!OLD_SERVER.has(a.code ?? '')) {
        const page = need(a, 'search_news', !!after).searchNewsPage;
        const skip = p.s ?? 0;
        const wanted = page.hits.slice(skip).map((h) => h._id);
        const rows = (await hydrate(wanted))(wanted).slice(0, p.r);
        const storyOf = await storiesOf(graphql, rows.map((x) => x.r.id));
        return newsPage(rows, storyOf, (k, cut) => {
          const r = p.r - k.length;
          if (r <= 0 || (cut && !k.length)) return pagingOf(true, undefined);
          if (!cut) return pagingOf(true, page.nextCursor ? more('search_news', { query }, 'after', { t: p.t, k: p.k, c: page.nextCursor, r, n: p.n }) : undefined);
          // A cut page goes on right after its last hit shown, in the window the server froze into its cursor.
          const at = skip + k.at(-1)!.i + 1;
          const pinned = page.nextCursor ? searchCursorBack(page.nextCursor, page.hits.length - at) : undefined;
          return pagingOf(true, more('search_news', { query }, 'after', pinned ? { t: p.t, k: p.k, c: pinned, r, n: p.n } : { ...p, r, s: at, m: size }));
        });
      }
      old.add('search_news');
    }
    if (after) throw cannotPage('search_news');
    const size = Math.min(limit, 25);
    const hits = need(await ask<{ searchNews: { _id: string }[] }>(graphql, 'SearchNews', SEARCH_NEWS, { query, limit: size }), 'search_news', false);
    const wanted = hits.searchNews.map((h) => h._id);
    const rows = (await hydrate(wanted))(wanted);
    // An older search server: its first page only, saying so when it holds more than was shown.
    const full = wanted.length >= size;
    return newsPage(rows, await storiesOf(graphql, rows.map((x) => x.r.id)), (k, cut) => pagingOf(true, undefined, limit > k.length && (full || cut) ? OLD_SERVER_NEXT : undefined));
  });

  type Articles = { articles: NewsArticleIn[]; itemCursors?: string[]; pageInfo: { endCursor?: string | null; hasNextPage: boolean } };
  tool('latest_news', async ({ country, limit, after }) => {
    const p = after ? decode('latest_news', country ?? '', after) : start('latest_news', country ?? '', limit);
    const args = country ? { country } : {};
    const first = Math.min(p.r, PER_REPLY, NEWEST_MAX);
    const get = (query: string, first: number) =>
      ask<{ articlesForCountry: Articles }>(graphql, 'GetArticlesForCountry', query, { countryCode: country ?? null, first, after: p.c, ...(query === LATEST ? { order: 'NEWEST' } : {}) });
    let a = old.has('latest_news') ? undefined : await get(LATEST, first);
    if (a && OLD_SERVER.has(a.code ?? '')) (old.add('latest_news'), (a = undefined));
    // An older news server pages by its page-end cursor, so a cut page is asked again for only the articles kept.
    const older = !a;
    const page = need(a ?? (await get(ARTICLES_FOR_COUNTRY, first)), 'latest_news', !!after).articlesForCountry;
    const rows = rowsOf(page.articles).slice(0, p.r);
    const storyOf = await storiesOf(graphql, rows.map((x) => x.r.id));
    const end = page.pageInfo.endCursor ?? undefined;
    return newsPage(
      rows,
      storyOf,
      (k, cut, again) => {
        const r = p.r - k.length;
        // A cut page goes on from its last kept article's own cursor; a whole one from the page's end.
        const c = cut ? (older ? (again ?? end) : k.length ? page.itemCursors?.[k.at(-1)!.i] : undefined) : page.pageInfo.hasNextPage ? end : undefined;
        return pagingOf(true, r > 0 && c ? more('latest_news', args, 'after', { ...p, c, r }) : undefined);
      },
      older ? async (k) => need(await get(ARTICLES_FOR_COUNTRY, k.at(-1)!.i + 1), 'latest_news', !!after).articlesForCountry.pageInfo.endCursor ?? undefined : undefined,
    );
  });

  type ReportsPage = { newsClusterForArticle: { clusterSize?: number | null; articles: { articles: NewsArticleIn[]; pageInfo: { endCursor?: string | null; hasNextPage: boolean } } } | null };
  type Headline = { clusterSize?: number | null; publisherCount?: number | null; cursor?: string | null; article: NewsArticleIn };
  type Headlines = { topHeadlinesForCountry: { headlines: Headline[]; pageInfo: { endCursor?: string | null; hasNextPage: boolean } } };
  // A list item: the lead report only, with how many reports and publishers the story has. A
  // publisherCount of 0 (an edition built before publishers were counted) is not known.
  const storyOut = (h: Headline) =>
    newsOut(h.article).map(({ language, ...lead }) => {
      const reportCount = Math.max(h.clusterSize ?? 1, 1);
      const publisherCount = typeof h.publisherCount === 'number' && h.publisherCount > 0 ? h.publisherCount : undefined;
      return { ...lead, ...(lean ? { language } : {}), reportCount, ...(publisherCount ? { publisherCount } : {}), ...shown(lead.title, lead.link, lead.publisher, { publishers: publisherCount, reports: reportCount, titleEn: lead.title_en }) };
    });
  type StoryOut = ReturnType<typeof storyOut>[number];

  tool('top_stories', async ({ country, limit, after, story }) => {
    if (story) {
      // Every publisher of one story: a report is where it was published, with its headline, link and language.
      const p = after ? decode('top_stories', `story:${story}`, after) : start('top_stories', `story:${story}`, limit);
      const get = (first: number) => ask<ReportsPage>(graphql, 'GetNewsClusterForArticle', STORY_REPORTS, { articleId: story, first, after: p.c });
      const got = need(await get(Math.min(p.r, REPORTS_PER_STORY)), 'top_stories', !!after).newsClusterForArticle;
      const rows = rowsOf(got?.articles.articles ?? []);
      const reports = rows.map(({ r }) => ({ ...(lean ? { id: r.id } : {}), title: r.title, ...(lean && r.title_en ? { title_en: r.title_en } : {}), publisher: r.publisher, link: r.link, language: r.language, ...(lean ? { publishedAt: r.publishedAt } : {}), ...shown(r.title, r.link, r.publisher, { titleEn: r.title_en }) }));
      const pi = got?.articles.pageInfo;
      // The server's cursor ends its whole page, so a cut page is asked again for only the reports kept.
      const make = (k: typeof reports, cut: boolean, c = pi?.endCursor ?? undefined) => {
        const r = p.r - k.length;
        const go = r > 0 && c && (cut || pi?.hasNextPage) ? more('top_stories', { story }, 'after', { ...p, c, r }) : undefined;
        return { story, reportCount: got?.clusterSize ?? reports.length, reports: k, ...(cut ? { truncated: true } : {}), ...pagingOf(false, go) };
      };
      const { kept, cut } = fit(reports, make, estimate);
      const again = cut && kept.length ? (need(await get(rows[kept.length - 1].i + 1), 'top_stories', !!after).newsClusterForArticle?.articles.pageInfo.endCursor ?? undefined) : undefined;
      return ok(make(kept, cut, cut ? again : undefined), estimate);
    }
    let p = after ? decode('top_stories', country ?? '', after) : start('top_stories', country ?? '', limit);
    const args = country ? { country } : {};
    // The newest articles stand in for top stories the server does not build. The hosted server (lean) never does this.
    const newestPageOf = (after: string | null) =>
      ask<{ articlesForCountry: Articles }>(graphql, 'GetArticlesForCountry', LATEST, { countryCode: country ?? null, first: Math.min(p.r, PER_REPLY, NEWEST_MAX), after, order: 'NEWEST' });
    const newestReply = (page: Articles) => {
      const rows = rowsOf(page.articles).slice(0, p.r);
      const make = (k: Row[], cut: boolean) => {
        const r = p.r - k.length;
        const c = cut ? (k.length ? page.itemCursors?.[k.at(-1)!.i] : undefined) : page.pageInfo.hasNextPage ? page.pageInfo.endCursor : undefined;
        const stories = k.map(({ r: { language: _, ...a } }) => ({ ...a, ...shown(a.title, a.link, a.publisher, { titleEn: a.title_en }) }));
        const paging = r > 0 && c ? more('top_stories', args, 'after', { ...p, c: NEWEST_CURSOR + c, r }) : undefined;
        return { scope: country ?? 'world', newest: true, summary: { stories: k.length }, stories, ...(cut ? { truncated: true } : {}), ...pagingOf(true, paging, NEWEST_SAY) };
      };
      const { kept, cut } = fit(rows, make, estimate);
      return ok(make(kept, cut), estimate);
    };
    if (!lean && p.c?.startsWith(NEWEST_CURSOR)) return newestReply(need(await newestPageOf(p.c.slice(NEWEST_CURSOR.length)), 'top_stories', true).articlesForCountry);
    const reply = (k: { s: StoryOut }[], cut: boolean, tail: object) => ({
      scope: country ?? 'world',
      windowHours: 24,
      summary: { stories: k.length, reports: k.reduce((n, x) => n + x.s.reportCount, 0) },
      stories: k.map((x) => x.s),
      ...(cut ? { truncated: true } : {}),
      ...tail,
    });
    const rowsFrom = (headlines: Headline[]) => headlines.flatMap((h, i) => storyOut(h).map((s) => ({ s, i })));
    const get = (query: string, first: number) => ask<Headlines>(graphql, 'GetTopHeadlinesForCountry', query, { countryCode: country ?? null, first, after: p.c });
    let a = old.has('top_stories') ? undefined : await get(TOP_PAGE, Math.min(p.r, PER_REPLY));
    // A headline's own cursor names its edition: when the edition was made again since, the list starts again from the top.
    let restarted: string | undefined;
    if (a?.code === 'EDITION_CHANGED' && p.c) {
      p = { ...p, c: null };
      restarted = EDITION_RESTARTED;
      a = await get(TOP_PAGE, Math.min(p.r, PER_REPLY));
    }
    if (a && OLD_SERVER.has(a.code ?? '')) (old.add('top_stories'), (a = undefined));
    // An older news server pages by its page-end cursor, so a cut page is asked again for only the headlines kept.
    const older = !a;
    const page = need(a ?? (await get(TOP_STORIES, Math.min(p.r, PER_REPLY))), 'top_stories', !!after).topHeadlinesForCountry;
    if (!lean && !p.c && page.headlines.length === 0) {
      const status = await ask<{ newsServerStatus: { headlineEditionsBuilt: boolean } }>(graphql, 'NewsServerStatus', SERVER_STATUS, {});
      if (status.data?.newsServerStatus?.headlineEditionsBuilt === false) {
        const newest = need(await newestPageOf(null), 'top_stories', false).articlesForCountry;
        if (newest.articles.length) return newestReply(newest);
      }
    }
    const rows = rowsFrom(page.headlines).slice(0, p.r);
    const end = page.pageInfo.endCursor ?? undefined;
    const tail = (k: typeof rows, cut: boolean, again?: string) => {
      const r = p.r - k.length;
      // Every page goes on from its last headline's own cursor, which carries the edition; an older server's from its page end.
      const c = older ? (cut ? (again ?? end) : page.pageInfo.hasNextPage ? end : undefined) : cut ? (k.length ? page.headlines[k.at(-1)!.i].cursor : undefined) : page.pageInfo.hasNextPage ? (page.headlines.at(-1)?.cursor ?? end) : undefined;
      return pagingOf(true, r > 0 && c ? more('top_stories', args, 'after', { ...p, c, r }) : undefined, restarted);
    };
    const { kept, cut } = fit(rows, (k, c) => reply(k, c, tail(k, c)), estimate);
    const again = older && cut && kept.length ? (need(await get(TOP_STORIES, kept.at(-1)!.i + 1), 'top_stories', !!after).topHeadlinesForCountry.pageInfo.endCursor ?? undefined) : undefined;
    return ok(reply(kept, cut, tail(kept, cut, again)), estimate);
  });
}

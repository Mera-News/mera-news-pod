// One article by its id: the page, what else reports it, and what the person did with it. No
// headline is ever logged.
import type { ArticleSurface, ArticleView, PodServices, RelatedSort } from '../plugin-api';
import type { AreaDeps } from './area';
import { factStatements, pickOf, publicationLists, viewContext, viewOfNews, viewOfSuggestion, type NewsRow, type ReaderContext, type SuggestionRow, type ViewContext } from './article-view';
import { markViewed, readCardStates } from './card-state';
import { client } from './client';
import { PodError } from './ledger';

/** A row of the pod with the fields only this file reads. */
export type FoundRow = SuggestionRow & { storyKey?: string | null };
/** The news server's article, as `getArticleById` answers it. */
type FoundNews = NewsRow & { description?: string | null };

type SavedItem = { origin: 'suggestion'; suggestion: FoundRow } | { origin: 'article'; article: FoundNews };
type Facets = { countries: { count: number }[]; languages: { count: number }[] };
type ArticleService = {
  getArticleById(id: string): Promise<FoundNews | null>;
  getRelatedArticlesPage(input: object): Promise<{ articles: FoundNews[]; pageInfo: { endCursor: string | null; hasNextPage: boolean }; restarted: boolean; facets: Facets | null }>;
};

const PAGE = 10;
const SORTS: Record<RelatedSort, string> = { best: 'RELEVANCE', newest: 'NEWEST', oldest: 'OLDEST' };
const SURFACES: Record<ArticleSurface, string> = { feed: 'feed', fact: 'sectioned', story: 'detail', saved: 'detail', explore: 'headlines', search: 'headlines' };
/** A server without related reports says so with one of these. */
const UNSUPPORTED = new Set(['NOT_ALLOWED', 'NOT_IN_LOCAL_MODE', 'NOT_IMPLEMENTED', 'GRAPHQL_VALIDATION_FAILED']);

const service = () => client<{ default: ArticleService }>('article-service').default;
const rowOf = (id: string) =>
  client<{ getSuggestionByArticleId(id: string): Promise<FoundRow | null> }>('database/services/article-suggestion-reads').getSuggestionByArticleId(id);
const clusterOf = (row: FoundRow) => row.clusters?.find((c) => c.stableClusterId)?.stableClusterId ?? null;
const unavailable = () => new PodError('news_unavailable', 'The news server could not answer.', 'try again in a minute');

/** The pod's row, else a saved copy, else the news server's article. */
export async function findArticle(id: string): Promise<{ row: FoundRow; news?: undefined } | { row?: undefined; news: FoundNews }> {
  const row = await rowOf(id);
  if (row) return { row };
  const saved = await client<{ loadSavedItems(): Promise<SavedItem[]> }>('database/services/saved-article-suggestion-service').loadSavedItems();
  for (const item of saved) {
    if (item.origin === 'suggestion' && item.suggestion.articleId === id) return { row: item.suggestion };
    if (item.origin === 'article' && item.article._id === id) return { news: item.article };
  }
  let news: FoundNews | null;
  try {
    news = await service().getArticleById(id);
  } catch {
    throw unavailable();
  }
  if (!news) throw new PodError('unknown_article', 'This article is not available any more.', 'open it from a list again');
  return { news };
}

/** The other rows of the Feed story this article belongs to. */
async function otherReports(id: string, c: ViewContext, leftOut: ReadonlySet<string>): Promise<FoundRow[]> {
  const [all, states] = await Promise.all([client<{ loadSuggestions(): Promise<FoundRow[]> }>('database/services/article-suggestion-reads').loadSuggestions(), readCardStates()]);
  const rows = all.filter((r) => r.articleId === id || !leftOut.has(r.articleId));
  // Grouped as the Feed groups them, or the page would list other reports than the card counted.
  const { buildReadSnapshot } = client<{ buildReadSnapshot(states: object, opened: ReadonlySet<string>, rows: FoundRow[]): unknown }>('feed-ordering/read-snapshot');
  const { buildFeedList } = client<{ buildFeedList(rows: FoundRow[], excluded: Set<string>, now: number, reader: ReaderContext | null, opts: object): { memberIds: string[] }[] }>('stores/feed-list-selector');
  const story = buildFeedList(rows, new Set(), Date.now(), c.reader, { includeReasonPending: true, includeUnscored: true, read: buildReadSnapshot(states, c.opened, rows) }).find((s) => s.memberIds.includes(id));
  const byArticle = new Map(rows.map((r) => [r.articleId, r]));
  return (story?.memberIds ?? []).filter((m) => m !== id).flatMap((m) => byArticle.get(m) ?? []);
}

/** What names the story on the card state once its row is gone. */
async function storyKeys(id: string, row: FoundRow | undefined, c: ViewContext, leftOut: ReadonlySet<string>): Promise<string[]> {
  if (!row) return [];
  const others = (await otherReports(id, c, leftOut)).slice(0, 10).map((r) => r.articleId);
  return [...others, clusterOf(row), row.storyKey && `sk:${row.storyKey}`].filter((k): k is string => !!k);
}

/** The report of this story by a publication the person subscribes to, among the pod's own rows. */
async function subscribedTo(row: FoundRow, c: ViewContext): Promise<ArticleView | null> {
  const found = await client<{ getSubscribedCoverageForArticle(id: string): Promise<{ siblingId: string } | null> }>('database/services/subscribed-sibling-service').getSubscribedCoverageForArticle(row._id);
  const sibling = found && (await client<{ getSuggestionByServerId(id: string): Promise<FoundRow | null> }>('database/services/article-suggestion-reads').getSuggestionByServerId(found.siblingId));
  return sibling ? viewOfSuggestion(sibling, c) : null;
}

export function createArticle(deps: AreaDeps): { article: PodServices['article']; clear?(): void; stop?(): void } {
  const view = (found: { row?: FoundRow; news?: FoundNews }, c: ViewContext): ArticleView => (found.row ? viewOfSuggestion(found.row, c) : viewOfNews(found.news!, c));

  return {
    article: {
      async get(id) {
        const found = await findArticle(id);
        const c = await viewContext(deps.hasAi());
        if (!found.row) return { kind: 'plain', article: viewOfNews(found.news, c) };
        const [facts, others] = await Promise.all([factStatements(), otherReports(id, c, deps.leftOut())]);
        return { kind: 'pick', article: pickOf(found.row, c, facts), moreReports: others.map((r) => viewOfSuggestion(r, c)) };
      },

      async visits(id) {
        const found = await findArticle(id);
        const source = found.row ? { name: found.row.publication_name, country: found.row.country_code } : { name: found.news.publicationSource?.publication_name, country: found.news.publicationSource?.country_code };
        const publication = source.name?.trim() ?? '';
        const count = await client<{ getVisitCountForPublication(name: string, country: string | null): Promise<number> }>('database/services/publication-visit-service').getVisitCountForPublication(publication, source.country ?? null);
        return { publication, count };
      },

      async related({ id, sort, after, from }) {
        const c = await viewContext(deps.hasAi());
        const row = await rowOf(id);
        const others = row ? (await otherReports(id, c, deps.leftOut())).map((r) => r.articleId) : [];
        const reader = c.reader;
        let page: Awaited<ReturnType<ArticleService['getRelatedArticlesPage']>>;
        try {
          page = await service().getRelatedArticlesPage({
            articleId: id,
            stableClusterId: row ? clusterOf(row) : null,
            sortMode: SORTS[sort],
            context: reader && {
              homeCountryAlpha3: reader.homeCountryAlpha3,
              otherCountriesAlpha3: reader.otherCountriesAlpha3,
              appLanguageBase: reader.appLanguageBase,
              preferredCountriesAlpha3: [...(reader.preferredCountriesAlpha3 ?? [])],
              ...publicationLists(reader),
            },
            excludeIds: others,
            first: PAGE,
            after,
          });
        } catch (error) {
          const codes = (error as { errors?: { extensions?: { code?: string } }[] }).errors?.map((e) => e.extensions?.code) ?? [];
          if (codes.some((code) => UNSUPPORTED.has(code ?? ''))) return { items: [], cursor: null, restarted: false, subscribed: null, count: null };
          throw unavailable();
        }
        const first = after === null || page.restarted;
        let items = page.articles.map((a) => viewOfNews(a, c));
        // Where the reader came from is listed first.
        if (first && from && from !== id) {
          const came = await findArticle(from).then((f) => view(f, c), () => null);
          if (came) items = [came, ...items.filter((a) => a.id !== from)];
        }
        const more = page.pageInfo.hasNextPage;
        const sum = (rows: { count: number }[]) => rows.reduce((n, r) => n + r.count, 0);
        const served = more ? page.facets && Math.max(sum(page.facets.countries), sum(page.facets.languages)) : page.articles.length;
        return {
          items,
          cursor: more ? page.pageInfo.endCursor : null,
          restarted: page.restarted,
          subscribed: first && row ? await subscribedTo(row, c) : null,
          count: first && served ? others.length + served : null,
        };
      },

      async opened(id, surface) {
        const row = (await rowOf(id)) ?? undefined;
        // An address can name anything: only an article that exists is marked.
        if (!row) await findArticle(id);
        const c = await viewContext(deps.hasAi());
        await client<{ recordOpen(input: object): Promise<void> }>('database/services/story-impression-service').recordOpen({
          articleId: id,
          suggestionId: row?._id ?? null,
          stableClusterId: row ? clusterOf(row) : null,
          surface: SURFACES[surface],
        });
        await markViewed(id, await storyKeys(id, row, c, deps.leftOut()));
        return { ok: true };
      },

      async visited(id) {
        const found = await findArticle(id);
        const a = found.news;
        const row = found.row;
        await client<{ recordPublicationVisit(input: object): Promise<void> }>('database/services/publication-visit-service').recordPublicationVisit(
          row
            ? {
                publicationName: row.publication_name,
                countryCode: row.country_code,
                articleId: id,
                articleSuggestionId: row._id,
                articleUrl: row.article_url,
                titleEn: row.title_en,
                titleOriginal: row.title_original,
                languageCode: row.language_code,
                imageUrl: row.image_url,
                pubDate: row.firstPubDate,
              }
            : {
                publicationName: a!.publicationSource?.publication_name,
                countryCode: a!.publicationSource?.country_code,
                articleId: id,
                articleUrl: a!.article_url,
                titleEn: a!.title_en_internal_only ?? a!.title_en ?? a!.title,
                titleOriginal: a!.title,
                languageCode: a!.original_language_code,
                imageUrl: a!.image_url,
                pubDate: a!.pubDate,
              },
        );
        const c = await viewContext(deps.hasAi());
        await markViewed(id, await storyKeys(id, row, c, deps.leftOut()));
        return { ok: true };
      },
    },
  };
}

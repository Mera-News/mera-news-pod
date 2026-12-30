// The one place a row of the pod, or an article of the news server, becomes what a page shows. Read
// `viewContext` once per request, then turn each row into a view with it.
import type { ArticleView, NoteState, PickArticle, PickLevel } from '../plugin-api';
import { reasonsOn } from './ai-service';
import { client } from './client';

/** The fields of the client's own row (`article-suggestion-reads`, and the suggestions among the saved items) a view needs. */
export interface SuggestionRow {
  _id: string;
  articleId: string;
  status: string;
  relevance: number | null;
  scoredWithV3?: boolean | null;
  reason: string | null;
  title_en: string | null;
  title_original: string | null;
  article_url: string | null;
  image_url: string | null;
  publication_name: string | null;
  country_code: string | null;
  language_code: string | null;
  firstPubDate: string;
  clusters?: { stableClusterId?: string | null }[];
  geoTags?: { city?: string | null; region?: string | null }[];
  factIds?: string[];
}

/** The fields of the news server's article a view needs. A query need not ask for all of them. */
export interface NewsRow {
  _id: string;
  title?: string | null;
  title_en?: string | null;
  title_en_internal_only?: string | null;
  article_url?: string | null;
  image_url?: string | null;
  original_language_code?: string | null;
  pubDate?: string | null;
  geo_tags?: { city?: string | null; region?: string | null }[] | null;
  publicationSource?: { publication_name?: string | null; country_code?: string | null; newsPublisherId?: string | null } | null;
}

/** What the person did, read once per request. Every set of ids holds article ids. */
export interface ViewContext {
  /** The client's own reader context, for its ranking functions. Null when it could not be read. */
  reader: ReaderContext | null;
  /** Normalised names; ask through `isStarred` and `isMuted`. */
  starred: ReadonlySet<string>;
  saved: ReadonlyMap<string, 'later' | 'archive'>;
  opened: ReadonlySet<string>;
  feedback: ReadonlySet<string>;
  /** Followed story id by member article id, and by stable cluster id. */
  storyOfArticle: ReadonlyMap<string, string>;
  storyOfCluster: ReadonlyMap<string, string>;
  /** The filter each kept row had matched, by suggestion id. */
  filters: Readonly<Record<string, string>>;
  /** Suggestion ids Mera is rating right now. */
  reading: ReadonlySet<string>;
  /** False with no AI service, or with reasons turned off: no note is on its way. */
  writesNotes: boolean;
}
/** The client's `loadUserGeoLanguageContext`: the fields the pod reads or sends. */
export interface ReaderContext {
  homeCountryAlpha3?: string | null;
  otherCountriesAlpha3?: string[];
  appLanguageBase?: string | null;
  preferredCountriesAlpha3?: ReadonlySet<string>;
  preferredPublications?: ReadonlySet<string>;
  subscribedPublications?: ReadonlySet<string>;
  publicationMultipliers?: ReadonlyMap<string, number>;
}

/** The person's starred publications as the news server takes them, for that one request. Never log them. */
export const publicationLists = (reader: ReaderContext | null) => ({
  preferredPublications: [...(reader?.preferredPublications ?? [])],
  subscribedPublications: [...(reader?.subscribedPublications ?? [])],
});

type SavedItem = { list: 'later' | 'archive' } & ({ origin: 'suggestion'; suggestion: { articleId: string } } | { origin: 'article'; article: { _id: string } });
interface StoryRow {
  id: string;
  memberArticleIds: string[] | null;
  stableClusterId: string | null;
}
type Database = { get(table: string): { query(): { fetch(): Promise<unknown[]> } } };

const normName = (name: string | null | undefined) => client<{ normPublicationName(name: string | null | undefined): string | null }>('algorithms/geo-language-priority').normPublicationName(name);

export const isStarred = (publisher: string | null, c: ViewContext): boolean => c.starred.has(normName(publisher) ?? '');
export const isMuted = (publisher: string | null, c: ViewContext): boolean =>
  client<{ isMutedPublication(name: string | null, reader: ReaderContext | null): boolean }>('feed-ordering/publication-tags').isMutedPublication(publisher, c.reader);

function committed(contextJson: string | null): boolean {
  try {
    return (JSON.parse(contextJson ?? 'null') as { committed?: unknown } | null)?.committed === true;
  } catch {
    return false;
  }
}

/** Reads this computer's database only, so a live page may call it. */
export async function viewContext(hasAi: boolean): Promise<ViewContext> {
  const { default: database } = client<{ default: Database }>('database/index');
  const [reader, saved, opened, feedback, stories] = await Promise.all([
    client<{ loadUserGeoLanguageContext(): Promise<ReaderContext | null> }>('user-context/user-geo-language-context').loadUserGeoLanguageContext(),
    client<{ loadSavedItems(): Promise<SavedItem[]> }>('database/services/saved-article-suggestion-service').loadSavedItems(),
    client<{ getOpenedSeenBreakdown(): Promise<{ articleIds: Set<string> }> }>('database/services/story-impression-service').getOpenedSeenBreakdown(),
    database.get('article_feedback').query().fetch() as Promise<{ articleId: string; contextJson: string | null }[]>,
    database.get('tracked_stories').query().fetch() as Promise<(StoryRow & { status: string })[]>,
  ]);
  const active = stories.filter((s) => s.status === 'active');
  return {
    reader,
    starred: reader?.preferredPublications ?? new Set(),
    saved: new Map(saved.map((s) => [s.origin === 'article' ? s.article._id : s.suggestion.articleId, s.list])),
    opened: opened.articleIds,
    feedback: new Set(feedback.filter((f) => committed(f.contextJson)).map((f) => f.articleId)),
    storyOfArticle: new Map(active.flatMap((s) => (s.memberArticleIds ?? []).map((id): [string, string] => [id, s.id]))),
    storyOfCluster: new Map(active.flatMap((s) => (s.stableClusterId ? [[s.stableClusterId, s.id] as [string, string]] : []))),
    filters: client<{ useHardFilterLabelStore: { getState(): { labels: Record<string, string> } } }>('stores/hard-filter-label-store').useHardFilterLabelStore.getState().labels,
    reading: client<{ useForYouStore: { getState(): { relevanceRun: { reading: ReadonlySet<string> } | null } } }>('stores/for-you-store').useForYouStore.getState().relevanceRun?.reading ?? new Set(),
    writesNotes: hasAi && reasonsOn(),
  };
}

/** Fact statements by fact id, for `pickOf`. */
export async function factStatements(): Promise<Map<string, string>> {
  const facts = await client<{ getFacts(): Promise<{ id: string; statement: string }[]> }>('database/services/fact-service').getFacts();
  const { primaryStatement } = client<{ primaryStatement(statement: string): string }>('stores/fact-rows-selector');
  return new Map(facts.map((f) => [f.id, primaryStatement(f.statement)]));
}

const titleCase = (s: string) => s.replace(/(^|[\s-])(\p{L})/gu, (_m, before: string, letter: string) => before + letter.toLocaleUpperCase());

/** The first place named: a town, else a region. Stored names are lowercase. */
function placeOf(tags: SuggestionRow['geoTags'] | null): string | null {
  for (const tag of tags ?? []) {
    const name = tag.city?.trim() || tag.region?.trim();
    if (name) return titleCase(name);
  }
  return null;
}

const link = (url: unknown, schemes: RegExp) => (typeof url === 'string' && schemes.test(url) ? url.slice(0, 2000) : null);

/** The publisher the client has seen this name under, when it is only one. */
const publisherOf = (name: string | null | undefined): string | null =>
  name
    ? client<{ groupPrefRowsByPublication(rows: { publicationName: string; scopeKind: null }[]): { publisherId: string | null }[] }>('database/services/publisher-source-names').groupPrefRowsByPublication([
        { publicationName: name, scopeKind: null },
      ])[0].publisherId
    : null;

function view(
  a: { id: string; suggestionId: string | null; original: string | null | undefined; english: string | null | undefined; lang: string | null | undefined; publisher: string | null | undefined; publisherId: string | null | undefined; country: string | null | undefined; tags: SuggestionRow['geoTags'] | null; url: unknown; image: unknown; at: string | null | undefined; clusters: (string | null | undefined)[] },
  c: ViewContext,
): ArticleView {
  const title = (a.original || a.english || '').trim().slice(0, 500);
  const english = a.english?.trim().slice(0, 500);
  const at = Date.parse(a.at ?? '');
  return {
    id: a.id,
    suggestionId: a.suggestionId,
    title,
    ...(english && english !== title ? { titleEn: english } : {}),
    // Without the original, the English headline is never labelled with another language.
    lang: a.original ? a.lang || 'und' : 'en',
    publisher: a.publisher ?? '',
    publisherId: a.publisherId ?? publisherOf(a.publisher),
    country: client<{ normAlpha3(code: string | null | undefined): string | null }>('algorithms/geo-language-priority').normAlpha3(a.country),
    place: placeOf(a.tags),
    url: link(a.url, /^https?:\/\//i),
    image: link(a.image, /^https:\/\//i),
    publishedAt: at > 0 ? new Date(at).toISOString() : null,
    starred: isStarred(a.publisher ?? null, c),
    saved: c.saved.get(a.id) ?? null,
    opened: c.opened.has(a.id),
    feedback: c.feedback.has(a.id),
    storyId: c.storyOfArticle.get(a.id) ?? a.clusters.map((id) => c.storyOfCluster.get(id ?? '')).find(Boolean) ?? null,
  };
}

export const viewOfSuggestion = (row: SuggestionRow, c: ViewContext): ArticleView =>
  view(
    {
      id: row.articleId,
      suggestionId: row._id,
      original: row.title_original,
      english: row.title_en,
      lang: row.language_code,
      publisher: row.publication_name,
      publisherId: null,
      country: row.country_code,
      tags: row.geoTags ?? null,
      url: row.article_url,
      image: row.image_url,
      at: row.firstPubDate,
      clusters: (row.clusters ?? []).map((x) => x.stableClusterId),
    },
    c,
  );

export const viewOfNews = (a: NewsRow, c: ViewContext): ArticleView =>
  view(
    {
      id: a._id,
      suggestionId: null,
      original: a.title,
      english: a.title_en ?? a.title_en_internal_only,
      lang: a.original_language_code,
      publisher: a.publicationSource?.publication_name,
      publisherId: a.publicationSource?.newsPublisherId,
      country: a.publicationSource?.country_code,
      tags: a.geo_tags ?? null,
      url: a.article_url,
      image: a.image_url,
      at: a.pubDate,
      clusters: [],
    },
    c,
  );

const LEVELS: Record<string, PickLevel> = { EMERGENCY: 'emergency', HIGH: 'high', MEDIUM: 'medium', LOW: 'low' };

function noteState(row: SuggestionRow, c: ViewContext): NoteState {
  const { isNotRead, isReadBelowGate } = client<{ isNotRead(row: SuggestionRow): boolean; isReadBelowGate(row: SuggestionRow): boolean }>('feed-ordering/pending-visibility');
  if (row.reason?.trim()) return 'reason';
  if (isNotRead(row)) return c.reading.has(row._id) ? 'reading' : 'notRead';
  if (row.status === 'excluded' || isReadBelowGate(row)) return 'discarded';
  if (!c.writesNotes) return 'off';
  return row.status === 'reason_pending' ? 'writing' : 'failed';
}

/** `facts` is `factStatements()`. */
export function pickOf(row: SuggestionRow, c: ViewContext, facts: ReadonlyMap<string, string>): PickArticle {
  const state = noteState(row, c);
  return {
    ...viewOfSuggestion(row, c),
    level: state === 'notRead' || state === 'reading' ? null : (LEVELS[client<{ bandOf(relevance: number | null): string }>('news-harness/feed-select/ownership').bandOf(row.relevance)] ?? null),
    note: {
      state,
      text: state === 'reason' ? row.reason!.trim() : null,
      facts: state === 'reason' ? [] : [...new Set((row.factIds ?? []).flatMap((id) => facts.get(id) ?? []))],
    },
    filtered: c.filters[row._id] ?? null,
  };
}

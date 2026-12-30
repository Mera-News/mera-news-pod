// Saved articles (Read later and Archive) and the exports. Every id here is an article id; the
// client's writers take a row id, so the row is found by its article first.
import type { ExportFile, ExportRequest, PickArticle, PodServices, SavedList, StoryPage, Words } from '../plugin-api';
import type { AreaDeps } from './area';
import { pickOf, viewContext, viewOfNews, type NewsRow, type SuggestionRow, type ViewContext } from './article-view';
import { markViewed } from './card-state';
import { client } from './client';
import { PodError } from './ledger';
import { buildSavedJson, buildSavedMarkdown, exportDay, toExportRows } from './ported/saved-articles-export';
import { groupSavedItems, parseGroupBy, type SavedGroupHeading, type SavedItem } from './ported/saved-groups';
import { buildStoryJson, buildStoryMarkdown, toStoryExportRows, type StoryRetainedRow } from './ported/story-export';
import { readPref, writePref } from './prefs';
import { serial } from './serial';
import { hold } from './undo';

/** A row of `saved_article_suggestions`: a save, or a copy kept for a followed story or a fact check. */
interface Row {
  id: string;
  articleId: string;
  origin: string | null;
  articleUrl: string | null;
  imageUrl: string | null;
  titleEn: string | null;
  reason: string | null;
  _raw: Record<string, unknown>;
  prepareDestroyPermanently(): unknown;
}
interface Table {
  query(): { fetch(): Promise<Row[]> };
  prepareCreate(build: (r: Row) => void): unknown;
}
type Database = { get(table: string): Table; write<T>(fn: () => Promise<T>): Promise<T>; batch(...ops: unknown[]): Promise<void> };

const database = () => client<{ default: Database }>('database/index').default;
const rows = () => database().get('saved_article_suggestions').query().fetch();
const rowsOf = async (articleId: string) => (await rows()).filter((r) => r.articleId === articleId);
const saves = () =>
  client<{
    RETENTION_ORIGINS: readonly string[];
    loadSavedItems(): Promise<SavedItem[]>;
    getSavedSuggestionByServerId(rowId: string): Promise<object | null>;
    saveSuggestion(s: object, list: SavedList): Promise<void>;
    saveStandaloneArticle(article: object, context: undefined, list: SavedList): Promise<void>;
    moveSavedToList(rowId: string, list: SavedList): Promise<boolean>;
    deleteSavedSuggestion(rowId: string): Promise<boolean>;
  }>('database/services/saved-article-suggestion-service');
const isSave = (r: Row) => !saves().RETENTION_ORIGINS.includes(r.origin ?? '');

const unknown = () => new PodError('unknown_article', 'That article could not be found.', 'pass the id of an article shown now');

const articleIdOf = (item: SavedItem) => (item.origin === 'article' ? item.article._id : item.suggestion.articleId);

/** A saved row as a card shows it. A plain article was never read by Mera. */
const cardOf = (item: SavedItem, c: ViewContext): PickArticle =>
  item.origin === 'suggestion'
    ? pickOf(item.suggestion, c, new Map())
    : { ...viewOfNews(item.article, c), level: null, note: { state: 'notRead', text: null, facts: [] }, filtered: null };

function titleOf(heading: SavedGroupHeading | null): Words | null {
  if (!heading) return null;
  if (heading.kind === 'fact') return { text: heading.statement };
  if (heading.kind === 'band') return { key: `relevance.a11y${heading.band[0]}${heading.band.slice(1).toLowerCase()}` };
  return { key: heading.kind === 'other' ? 'library.saved.groupOther' : 'library.saved.groupNoPriority' };
}

// shortcut: language names are English, pass the site's language when it has a second one.
const languageName = (code: string): string | null => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? null;
  } catch {
    return null;
  }
};

/** The words of the file itself. `labels`: docTitle, docExported (may hold `{{date}}`), reasonLabel, aiLabel. */
const wordsOf = (q: ExportRequest) => ({
  docTitle: q.labels.docTitle ?? '',
  docExported: (q.labels.docExported ?? '').replace('{{date}}', exportDay()),
  reasonLabel: q.labels.reasonLabel ?? '',
  languageName,
});
const fileName = (stem: string, q: ExportRequest) => `${stem}.${q.format === 'markdown' ? 'md' : 'json'}`;

export function savedFile(items: SavedItem[], q: ExportRequest): ExportFile {
  const chosen = q.ids === 'all' ? items : items.filter((i) => q.ids.includes(articleIdOf(i)));
  const options = { includeReason: q.reasons, includeImage: q.images };
  const out = toExportRows(chosen, options);
  return { name: fileName('mera-saved-articles', q), text: q.format === 'markdown' ? buildSavedMarkdown(out, wordsOf(q)) : buildSavedJson(out, options) };
}

/** One article of each timeline entry, the head or the copy the page's filter shows, with the link and the note from the copy kept for the story. */
export function storyFile(page: Pick<StoryPage, 'story' | 'entries'>, retained: ReadonlyMap<string, StoryRetainedRow>, q: ExportRequest): ExportFile {
  const members = page.entries
    .flatMap((e) => (q.ids === 'all' ? e.article : ([e.article, ...e.copies].find((a) => q.ids.includes(a.id)) ?? [])))
    .map((a) => ({
      articleId: a.id,
      title: a.titleEn ?? a.title,
      pubDateMs: Date.parse(a.publishedAt ?? '') || 0,
      publicationName: a.publisher || undefined,
      languageCode: a.lang === 'und' ? undefined : a.lang,
      countryCode: a.country ?? undefined,
      imageUrl: a.image ?? undefined,
    }));
  const options = { includeReason: q.reasons, includeImage: q.images };
  const out = toStoryExportRows(members, retained, options);
  const story = { headline: page.story.title, headlineAiGenerated: page.story.titleIsAi };
  return {
    name: fileName('mera-story', q),
    text:
      q.format === 'markdown'
        ? buildStoryMarkdown(out, { ...wordsOf(q), headline: story.headline, headlineAiLabel: story.headlineAiGenerated ? q.labels.aiLabel : undefined })
        : buildStoryJson(out, story, options),
  };
}

/** Puts the article's rows back exactly as they were, with the date each was saved. */
async function restore(articleId: string, before: Record<string, unknown>[]): Promise<void> {
  const db = database();
  const now = await rowsOf(articleId);
  await db.write(async () => {
    await db.batch(...now.map((r) => r.prepareDestroyPermanently()));
    await db.batch(
      ...before.map(({ _status, _changed, ...raw }) => db.get('saved_article_suggestions').prepareCreate((r) => void Object.assign(r._raw, raw))),
    );
  });
}

/** Saves an article the person has no save of yet, from the best copy at hand. */
async function saveNew(articleId: string, list: SavedList): Promise<string[]> {
  const suggestion = await client<{ getSuggestionByArticleId(id: string): Promise<(SuggestionRow & { storyKey?: string | null }) | null> }>(
    'database/services/article-suggestion-reads',
  ).getSuggestionByArticleId(articleId);
  if (suggestion) {
    await saves().saveSuggestion(suggestion, list);
    const clusters = (suggestion.clusters ?? []).flatMap((x) => x.stableClusterId ?? []);
    return [...clusters, ...(suggestion.storyKey ? [`sk:${suggestion.storyKey}`] : [])];
  }
  // A copy kept for a followed story or a fact check outlives the news server's own.
  const [kept] = await rowsOf(articleId);
  if (kept) {
    const copy = await saves().getSavedSuggestionByServerId(kept.id);
    if (copy) {
      await saves().saveSuggestion(copy, list);
      return [];
    }
  }
  // A plain article: the news server's, else the copy of one opened in the last 30 days.
  const { ArticleService } = client<{ ArticleService: { getArticleById(id: string): Promise<NewsRow | null> } }>('article-service');
  let failed = false;
  let article: NewsRow | null = await ArticleService.getArticleById(articleId).catch(() => ((failed = true), null));
  if (!article) {
    const visit = await client<{
      getVisitedArticleById(id: string): Promise<{ titleEn: string | null; titleOriginal: string | null; articleUrl: string | null; imageUrl: string | null; languageCode: string | null; publicationName: string; countryCode: string | null; pubDate: number | null } | null>;
    }>('database/services/publication-visit-service').getVisitedArticleById(articleId);
    if (visit) {
      article = {
        _id: articleId,
        title: visit.titleOriginal ?? visit.titleEn,
        title_en: visit.titleEn,
        article_url: visit.articleUrl,
        image_url: visit.imageUrl,
        original_language_code: visit.languageCode,
        pubDate: visit.pubDate ? new Date(visit.pubDate).toISOString() : null,
        publicationSource: { publication_name: visit.publicationName, country_code: visit.countryCode },
      };
    }
  }
  if (!article) {
    if (failed) throw new PodError('news_unavailable', 'The news server could not answer, so nothing was saved.', 'try again in a minute');
    throw unknown();
  }
  await saves().saveStandaloneArticle(article, undefined, list);
  return [];
}

export function createLibrary(deps: AreaDeps): { library: PodServices['library']; clear?(): void; stop?(): void } {
  const itemsOf = async (list: SavedList) => (await saves().loadSavedItems()).filter((i) => i.list === list);
  const library: PodServices['library'] = {
    async saved(list) {
      const [items, stored, c] = await Promise.all([itemsOf(list), readPref('saved_group_by'), viewContext(deps.hasAi())]);
      const groupBy = parseGroupBy(stored);
      const facts = groupBy === 'facts' ? await client<{ getFacts(): Promise<{ id: string; statement: string; metadata?: { topics?: string[] } }[]> }>('database/services/fact-service').getFacts() : [];
      return {
        groupBy,
        groups: groupSavedItems(items, groupBy, facts).map((g) => ({ title: titleOf(g.heading), articles: g.items.map((i) => cardOf(i, c)) })),
        total: items.length,
      };
    },

    async setGroupBy(by) {
      await writePref('saved_group_by', by);
      return { ok: true };
    },

    save: (id, list) =>
      serial('library', async () => {
        const all = await rowsOf(id);
        const before = all.map((r) => ({ ...r._raw }));
        const mine = all.filter(isSave);
        let keys: string[] = [];
        if (mine.length) for (const r of mine) await saves().moveSavedToList(r.id, list);
        else keys = await saveNew(id, list);
        await markViewed(id, keys);
        const undo = hold(() =>
          serial('library', async () => {
            if (before.length) return restore(id, before);
            // Through the client's own delete: a story followed since keeps its copy.
            for (const r of await rowsOf(id)) await saves().deleteSavedSuggestion(r.id);
          }),
        );
        return { saved: list, undo };
      }),

    unsave: (id) =>
      serial('library', async () => {
        const all = await rowsOf(id);
        const mine = all.filter(isSave);
        if (!mine.length) throw unknown();
        const before = all.map((r) => ({ ...r._raw }));
        for (const r of mine) {
          if (!(await saves().deleteSavedSuggestion(r.id))) throw new PodError('write_failed', 'The change could not be saved.', 'try again');
        }
        return { undo: hold(() => serial('library', () => restore(id, before))) };
      }),

    async export(q) {
      if (q.what !== 'story') return savedFile(await itemsOf(q.what === 'archive' ? 'archive' : 'later'), q);
      const page = await deps.services.followed.page(q.storyId ?? '');
      const retained = new Map((await rows()).map((r) => [r.articleId, { article_url: r.articleUrl, reason: r.reason, title_en: r.titleEn, image_url: r.imageUrl }]));
      return storyFile(page, retained, q);
    },
  };
  return { library };
}

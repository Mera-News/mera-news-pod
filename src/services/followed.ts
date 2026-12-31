// The stories the person follows, read and changed the way the Mera News app does: the client's
// tracked_stories rows and its own follow, unfollow and remove writers, so a paired phone sees the
// same. The timeline fold (copies of one event shown once) is the app's display rule, ported.
import type { FollowedArticle, FollowedStoryView, PodServices, StoryIdea, StoryKeepFor } from '../plugin-api';
import { viewContext, viewOfNews, type ViewContext } from './article-view';
import { client } from './client';
import { PodError } from './ledger';
import { buildTimeline, foldTimeline } from './ported/merge-timeline';
import { writePref } from './prefs';
import { MAX_HEADLINE } from './onboarding';
import { MAX_TOPIC } from './profile';

const PAGE_DEFAULT = 20;
const PAGE_MAX = 50;
/** A suggestion row's link is used only while the row is this young: the server drops an article at 48 hours. */
const LINK_MS = 48 * 3600_000;
/** Bare cards filled from local rows per read, as the app does. */
const MAX_SOURCE_HYDRATE = 30;
/** How long a list of stories to follow waits for one headline list before it asks with the other, as in the app. */
const HEADLINE_WAIT_MS = 8000;
/** The pause before an empty, failed or partial list of stories to follow is asked again. */
const IDEAS_RETRY_MS = 10 * 60_000;
/** Headlines of the reader's country sent for the ideas, as many as the client's prompt reads; every other list sends HOT_HEADLINES. */
const IDEA_HEADLINES = 20;

interface Snapshot {
  articleId: string;
  title: string;
  titleOriginal?: string;
  pubDateMs: number;
  imageUrl?: string;
  publicationName?: string;
  languageCode?: string;
  countryCode?: string;
  storyKey?: string;
  readingScore?: number;
}
interface Row {
  id: string;
  llmHeadline: string | null;
  topicText: string | null;
  fallbackTitle: string;
  unseenCount: number;
  lastUpdateAt: Date | null;
  createdAt: Date;
  status: 'active' | 'ended';
  memberArticleIds: string[];
  memberSnapshots: Snapshot[];
  keepFor: string | null;
  checkGaps: { fromMs: number; toMs: number }[];
  /** The newest publication date the person has seen. */
  seenPubWatermarkMs: number | null;
}
interface Suggestion {
  title_en: string | null;
  title_original: string | null;
  article_url: string | null;
  image_url: string | null;
  publication_name: string | null;
  language_code: string | null;
  country_code: string | null;
  storyKey?: string | null;
  readingScore?: number | null;
  createdAt: string;
  firstPubDate: string;
  clusters?: { stableClusterId?: string | null }[];
}
type Entry = { head: Snapshot; copies: Snapshot[] };
type Headline = { title: string; publisherCount: number };

const hotTopics = () =>
  client<{
    HOT_HEADLINES: number;
    hotHeadlines(groups: unknown[], kind: string, max: number): Headline[];
    trendingStories(stories: { label: string; headline: number }[], country: number[], world: number[]): string[];
  }>('onboarding-data/hot-topics');
const tracked = () =>
  client<{
    getTrackedStoryById(id: string): Promise<Row | null>;
    sortTrackedStories(rows: Row[]): Row[];
    markSeen(id: string): Promise<void>;
    advanceSeenWatermark(id: string, ms: number): Promise<void>;
    backfillSnapshotSource(id: string, patches: Map<string, Partial<Snapshot>>): Promise<void>;
    findActiveTrackedId(q: { stableClusterId?: string | null; articleId?: string | null; searchText?: string | null }): Promise<string | null>;
  }>('database/services/tracked-story-service');
const actions = () =>
  client<{
    trackStoryWithProposal(subject: object, scope: { label: string; searchText: string }): Promise<'followed' | 'already' | 'skipped'>;
    deleteTrackedStoryById(id: string): Promise<boolean>;
    disownStoryMember(id: string, articleId: string): Promise<boolean>;
    setStoryKeepFor(id: string, keepFor: StoryKeepFor): Promise<boolean>;
  }>('tracking/track-actions');
const keep = () => client<{ readKeepFor(raw: string | null): StoryKeepFor; isStoryKeepFor(raw: unknown): raw is StoryKeepFor }>('tracking/story-keep');
const localRow = (id: string) => client<{ getSuggestionByArticleId(id: string): Promise<Suggestion | null> }>('database/services/article-suggestion-reads').getSuggestionByArticleId(id);
const database = () => client<{ default: { get(t: string): { query(): { fetch(): Promise<Row[]> }; find(id: string): Promise<{ articleUrl: string | null; imageUrl: string | null }> } } }>('database/index').default;

const bad = (message: string) => new PodError('bad_input', message, 'correct it and call again; nothing was changed');
const unknown = () => new PodError('unknown_story', 'The person follows no story with that id.', 'call followed.list for the stories followed now');
const failed = () => new PodError('write_failed', 'The change could not be saved.', 'try again; if it keeps failing, restart the pod');
const foldKeys = (c: Snapshot) => client<{ foldKeysOf(s: Snapshot): string[] }>('tracking/story-fold-key').foldKeysOf(c);
const iso = (d: Date | null | undefined) => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : new Date(0).toISOString());
const https = (u: unknown) => (typeof u === 'string' && /^https:\/\//.test(u) ? u.slice(0, 2000) : null);
const ID = /^[\w.:-]{1,100}$/;
/** The profile's topic rule: no control or format character, except the joiners Persian and Indic scripts need. */
const plain = (t: string, max: number) => t.length >= 1 && t.length <= max && !/(?![\u200c\u200d])[\p{Cc}\p{Cf}]/u.test(t);

function article(s: Snapshot, url: string | null, image?: string | null): FollowedArticle {
  const title = (s.titleOriginal || s.title).slice(0, 500);
  return {
    id: s.articleId,
    title,
    ...(s.title && s.title !== title ? { titleEn: s.title.slice(0, 500) } : {}),
    // A snapshot's `title` is English: without the original, English is never labelled with another language.
    lang: s.titleOriginal ? s.languageCode || 'und' : 'en',
    publisher: s.publicationName ?? '',
    ...(s.countryCode ? { country: s.countryCode } : {}),
    url,
    image: https(image ?? s.imageUrl),
    publishedAt: s.pubDateMs > 0 ? new Date(s.pubDateMs).toISOString() : null,
  };
}

async function view(r: Row): Promise<FollowedStoryView> {
  // The newest snapshot among the current members, as the app's Stories row shows it.
  const ids = new Set(r.memberArticleIds ?? []);
  const latest = (r.memberSnapshots ?? []).filter((s) => ids.has(s.articleId)).reduce<Snapshot | null>((best, s) => (!best || s.pubDateMs > best.pubDateMs ? s : best), null);
  return {
    id: r.id,
    title: (r.llmHeadline ?? r.topicText ?? r.fallbackTitle ?? '').slice(0, 300),
    // A title that is the person's own words, or the article's headline, was written by no AI.
    titleIsAi: !!r.llmHeadline && r.llmHeadline !== r.fallbackTitle?.replace(/\s+/g, ' ').trim(),
    newCount: r.unseenCount ?? 0,
    // Copies of one story count once, as on the app's row.
    articles: foldTimeline(buildTimeline(r.memberSnapshots ?? []), foldKeys, () => 0).length,
    latest: latest ? await linkOf(latest.articleId).then((link) => article(latest, link.url, link.image)) : null,
    updatedAt: iso(r.lastUpdateAt ?? r.createdAt),
    followedAt: iso(r.createdAt),
    status: r.status === 'ended' ? 'ended' : 'active',
    keepFor: keep().readKeepFor(r.keepFor),
    gaps: (r.checkGaps ?? []).map((g) => ({ from: iso(new Date(g.fromMs)), to: iso(new Date(g.toMs)) })),
  };
}

/** Fills the source fields a bare card lacks from the local row, and keeps them on the story, as the app's timeline does. */
async function hydrateSource(id: string, cards: Snapshot[]): Promise<Snapshot[]> {
  const bare = cards.filter((c) => !c.languageCode || !c.countryCode || !c.storyKey || !c.titleOriginal).slice(0, MAX_SOURCE_HYDRATE);
  const rows = await Promise.all(bare.map((c) => localRow(c.articleId)));
  const patches = new Map<string, Partial<Snapshot>>();
  rows.forEach((r, i) => {
    if (!r) return;
    const patch = { languageCode: r.language_code ?? undefined, countryCode: r.country_code ?? undefined, storyKey: r.storyKey ?? undefined, titleOriginal: r.title_original ?? undefined, readingScore: r.readingScore ?? undefined };
    if (Object.values(patch).some(Boolean)) patches.set(bare[i].articleId, patch);
  });
  if (!patches.size) return cards;
  await tracked().backfillSnapshotSource(id, patches);
  return cards.map((c) => {
    const p = patches.get(c.articleId);
    return p ? { ...c, languageCode: c.languageCode ?? p.languageCode, countryCode: c.countryCode ?? p.countryCode, storyKey: c.storyKey ?? p.storyKey, titleOriginal: c.titleOriginal ?? p.titleOriginal, readingScore: c.readingScore ?? p.readingScore } : c;
  });
}

/** A story's timeline, deduped by article, filled and folded; the head is the copy the app shows this person. */
async function entriesOf(row: Row): Promise<{ cards: Snapshot[]; entries: Entry[] }> {
  const cards = buildTimeline(row.memberSnapshots ?? []);
  const filled = await hydrateSource(row.id, cards);
  const { makeRepCompare } = client<{ makeRepCompare(ctx: unknown): (a: unknown, b: unknown) => number }>('algorithms/representative-compare');
  const { loadUserGeoLanguageContext } = client<{ loadUserGeoLanguageContext(): Promise<unknown> }>('user-context/user-geo-language-context');
  const compare = makeRepCompare(await loadUserGeoLanguageContext());
  const item = (c: Snapshot) => ({ s: { _id: c.articleId, firstPubDate: c.pubDateMs ? new Date(c.pubDateMs).toISOString() : null, rawScore: null, publication_name: c.publicationName ?? null, country_code: c.countryCode ?? null, language_code: c.languageCode ?? null, image_url: c.imageUrl ?? null, readingScore: c.readingScore ?? null } });
  return { cards, entries: foldTimeline(filled, foldKeys, (a, b) => compare(item(a), item(b))) };
}

/** The kept link: a kept row (a save, or held for the story or a fact check), else the suggestion row while the server still holds the article. */
async function linkOf(articleId: string): Promise<{ url: string | null; image?: string | null }> {
  const kept = await database().get('saved_article_suggestions').find(articleId).catch(() => null);
  if (kept?.articleUrl) return { url: kept.articleUrl, image: kept.imageUrl };
  const row = await localRow(articleId);
  if (row?.article_url && Date.now() - Date.parse(row.createdAt) < LINK_MS) return { url: row.article_url, image: row.image_url };
  return { url: null };
}

/** One timeline card as every page shows an article. */
async function shownOf(card: Snapshot, storyId: string, context: ViewContext) {
  const link = await linkOf(card.articleId);
  const view = viewOfNews(
    {
      _id: card.articleId,
      title: card.titleOriginal,
      title_en: card.title,
      original_language_code: card.languageCode,
      article_url: link.url,
      image_url: link.image ?? card.imageUrl,
      pubDate: card.pubDateMs > 0 ? new Date(card.pubDateMs).toISOString() : null,
      publicationSource: { publication_name: card.publicationName, country_code: card.countryCode },
    },
    context,
  );
  return { ...view, storyId };
}

/** As the app's timeline: clear the count, and stamp the newest article seen so older ones found later are not new. */
async function markRead(row: Row, cards: readonly Snapshot[]): Promise<void> {
  const newest = Math.max(0, ...cards.map((c) => c.pubDateMs || 0));
  // Nothing left to clear writes nothing, or a page that marks what it reloads would reload for ever.
  if (!row.unseenCount && newest <= (row.seenPubWatermarkMs ?? 0)) return;
  await tracked().markSeen(row.id);
  if (newest > 0) await tracked().advanceSeenWatermark(row.id, newest);
}

/** The reader's own country and the app's language, for the lists of stories to follow. */
async function reader() {
  const own = await client<{ readOwnCountry(): Promise<string | null> }>('database/services/location-service').readOwnCountry();
  const alpha3 = own ? client<{ alpha2ToAlpha3(a: string): string | null }>('explore/scopes').alpha2ToAlpha3(own) : null;
  const name = alpha3 ? client<{ getCountryName(a3: string): string }>('algorithms/country-utils').getCountryName(alpha3) : '';
  const language = client<{ useAppLanguageStore: { getState(): { appLanguage: string } } }>('stores/app-language-store').useAppLanguageStore.getState().appLanguage;
  return { alpha3, country: { code: alpha3 ? own! : '', name }, language };
}

/** Today's top headlines of a country (null: the world), or none when the news server is slow or fails. */
async function headlines(alpha3: string | null, language: string, max: number): Promise<Headline[]> {
  type Page = { headlines: { article: object; publisherCount?: number | null }[] };
  const { ArticleService } = client<{ ArticleService: { getWorldHeadlines(c: string | null, o: { first: number; language: string }): Promise<Page> } }>('article-service');
  const { hotHeadlines } = hotTopics();
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<Headline[]>((resolve) => (timer = setTimeout(resolve, HEADLINE_WAIT_MS, [])));
  const asked = ArticleService.getWorldHeadlines(alpha3, { first: max, language }).then(
    (p) => hotHeadlines([{ kind: 'world', cards: p.headlines.map((h) => ({ kind: 'headline', article: h.article, publisherCount: h.publisherCount ?? 0 })) }], 'world', max),
    () => [],
  );
  return Promise.race([asked, late]).finally(() => clearTimeout(timer));
}

/** A story already followed is not offered again. */
async function notFollowed(ideas: StoryIdea[]): Promise<StoryIdea[]> {
  const { normalizeTopicText } = client<{ normalizeTopicText(s: string): string }>('database/services/topic-service');
  const followed = new Set(
    (await database().get('tracked_stories').query().fetch())
      .filter((r) => r.status === 'active')
      .flatMap((r) => [r.topicText, r.llmHeadline, r.fallbackTitle].flatMap((t) => (t ? [normalizeTopicText(t)] : []))),
  );
  return ideas.filter((r) => !followed.has(normalizeTopicText(r.label)) && !followed.has(normalizeTopicText(r.search)));
}

/** One ask per list, country and language for the process. A list that is not `whole` is asked again after a pause. */
function keptAsks() {
  const kept = new Map<string, { until: number; rows: Promise<StoryIdea[]> }>();
  return (key: string, ask: () => Promise<{ rows: StoryIdea[]; whole: boolean }>): Promise<StoryIdea[]> => {
    const last = kept.get(key);
    if (last && Date.now() < last.until) return last.rows;
    const entry = { until: Infinity, rows: Promise.resolve<StoryIdea[]>([]) };
    entry.rows = ask()
      .catch(() => ({ rows: [], whole: false }))
      .then(async ({ rows, whole }) => {
        if (!whole) entry.until = Date.now() + IDEAS_RETRY_MS;
        // A failed second ask keeps the rows already offered.
        return rows.length ? rows : ((await last?.rows) ?? []);
      });
    kept.set(key, entry);
    return entry.rows;
  };
}

async function story(id: unknown): Promise<Row> {
  if (typeof id !== 'string' || !ID.test(id)) throw bad('id must be the id of a followed story.');
  const row = await tracked().getTrackedStoryById(id);
  if (!row) throw unknown();
  return row;
}

export function createFollowed(deps: { hasAi(): boolean }): PodServices['followed'] {
  // Follows run one at a time: the client checks for the same story, then writes, with awaits between.
  let chain: Promise<unknown> = Promise.resolve();
  const serially = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };
  const asked = keptAsks();
  return {
    async page(id) {
      const row = await story(id);
      const [out, { entries }, context] = await Promise.all([view(row), entriesOf(row), viewContext(deps.hasAi())]);
      const seenTo = row.seenPubWatermarkMs;
      // The whole story at once: the client holds at most 2,000 articles for one.
      const rows = await Promise.all(
        entries.map(async (e) => ({
          article: await shownOf(e.head, row.id, context),
          copies: await Promise.all(e.copies.map((c) => shownOf(c, row.id, context))),
          // New only when no copy was there to be seen, as the client counts its new ones.
          isNew: seenTo !== null && [e.head, ...e.copies].every((c) => c.pubDateMs > seenTo),
        })),
      );
      return { story: { ...out, articles: rows.length }, grows: deps.hasAi(), entries: rows, articles: rows.length };
    },

    async seen(id) {
      await writePref('stories_page_opened', '1');
      if (id === undefined) return { ok: true };
      const row = await story(id);
      await markRead(row, row.memberSnapshots ?? []);
      return { ok: true };
    },

    async ideas() {
      if (!deps.hasAi()) return { rows: [] };
      const { alpha3, country, language } = await reader();
      const rows = await asked(`ideas|${alpha3 ?? ''}|${language}`, async () => {
        const [here, there] = await Promise.all([alpha3 ? headlines(alpha3, language, IDEA_HEADLINES) : [], headlines(null, language, hotTopics().HOT_HEADLINES)]);
        if (!here.length && !there.length) return { rows: [], whole: false };
        const { suggestFollowIdeas } = client<{
          suggestFollowIdeas(input: { country: { code: string; name: string }; headlines: string[]; world: string[] }, opts: { language: string }): Promise<{ rows: StoryIdea[]; complete: boolean } | null>;
        }>('onboarding-ai/follow-ideas');
        const found = await suggestFollowIdeas({ country, headlines: here.map((h) => h.title), world: there.map((h) => h.title) }, { language });
        return { rows: found?.rows ?? [], whole: !!found?.complete && found.rows.length > 0 };
      });
      return { rows: await notFollowed(rows) };
    },

    async trending() {
      if (!deps.hasAi()) return { rows: [], settled: true };
      const { alpha3, country, language } = await reader();
      const all = await asked(`trending|${alpha3 ?? ''}|${language}`, async () => {
        const { HOT_HEADLINES, trendingStories } = hotTopics();
        const [here, there] = await Promise.all([alpha3 ? headlines(alpha3, language, HOT_HEADLINES) : [], headlines(null, language, HOT_HEADLINES)]);
        if (!here.length && !there.length) return { rows: [], whole: false };
        const { suggestHotStories } = client<{
          suggestHotStories(input: { country: { code: string; name: string }; headlines: string[]; world: string[] }, opts: { language: string }): Promise<{ label: string; headline: number }[] | null>;
        }>('onboarding-ai');
        const stories = await suggestHotStories({ country, headlines: here.map((h) => h.title), world: there.map((h) => h.title) }, { language });
        const labels = stories ? trendingStories(stories, here.map((h) => h.publisherCount), there.map((h) => h.publisherCount)) : [];
        return { rows: labels.map((label) => ({ label, search: label })), whole: labels.length > 0 && there.length > 0 && (!alpha3 || here.length > 0) };
      });
      return { rows: await notFollowed(all), settled: true };
    },

    async list() {
      const rows = (await database().get('tracked_stories').query().fetch()).filter((r) => r.status === 'active');
      return { stories: await Promise.all(tracked().sortTrackedStories(rows).map(view)) };
    },

    async get(id, options = {}) {
      const limit = options.limit ?? PAGE_DEFAULT;
      if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_MAX) throw bad(`limit must be a whole number from 1 to ${PAGE_MAX}.`);
      const after = options.after;
      const m = after === undefined ? null : /^(\d{1,16}):([\w.:-]{1,100})$/.exec(String(after));
      if (after !== undefined && !m) throw bad('after must be a cursor a call to followed.get gave.');
      const row = await story(id);
      const out = await view(row);
      const { cards, entries } = await entriesOf(row);
      // Keyset by the head's date and id, so a story that grew since the last page repeats nothing.
      const start = m ? entries.findIndex((e) => e.head.pubDateMs < Number(m[1]) || (e.head.pubDateMs === Number(m[1]) && e.head.articleId > m[2])) : 0;
      const page = start < 0 ? [] : entries.slice(start, start + limit);
      const more = start >= 0 && start + limit < entries.length;
      const last = page.at(-1);
      const heads = await Promise.all(page.map(async (e) => {
        const link = await linkOf(e.head.articleId);
        return { head: article(e.head, link.url, link.image), copies: e.copies.length };
      }));
      if (options.markSeen === true) await markRead(row, cards);
      return { story: out, entries: heads, cursor: more && last ? `${last.head.pubDateMs}:${last.head.articleId}` : null, more };
    },

    async follow(input) {
      const text = typeof input?.text === 'string' ? input.text.trim().replace(/\s+/g, ' ') : '';
      const max = input?.fromArticleId === undefined ? MAX_TOPIC : MAX_HEADLINE;
      if (!plain(text, max)) throw bad(`text must be 1 to ${max} characters.`);
      const label = input.label === undefined ? text : typeof input.label === 'string' ? input.label.trim().replace(/\s+/g, ' ') : '';
      if (!plain(label, max)) throw bad(`label must be 1 to ${max} characters.`);
      const from = input.fromArticleId;
      if (from !== undefined && (typeof from !== 'string' || !ID.test(from))) throw bad('fromArticleId must be an article id.');

      // A follow from typed text has no article, as in the app's own follow chat.
      let subject = { origin: 'article', surface: 'pod', articleId: '', title: '', pubDate: null as string | null, stableClusterId: null as string | null, publicationName: null as string | null, countryCode: null as string | null, languageCode: null as string | null };
      if (from) {
        let a = await localRow(from);
        if (!a) {
          const { ArticleService } = client<{ ArticleService: { getArticlesForTopicsByIds(ids: string[]): Promise<{ articles: (Suggestion & { _id: string; title?: string | null; pubDate?: string | null })[] }> } }>('article-service');
          const found = await ArticleService.getArticlesForTopicsByIds([from]).then((r) => r.articles.find((x) => x._id === from), () => {
            throw new PodError('news_unavailable', 'The news server could not answer, so nothing was followed.', 'try again in a minute');
          });
          if (!found) throw new PodError('unknown_article', 'Mera News has no article with that id now.', 'follow by text alone, or pass an id from a story shown now');
          a = { ...found, title_original: found.title ?? null, firstPubDate: found.pubDate ?? '' };
        }
        subject = {
          ...subject,
          origin: 'suggestion',
          articleId: from,
          title: a.title_en || a.title_original || '',
          pubDate: a.firstPubDate || null,
          stableClusterId: a.clusters?.find((c) => c?.stableClusterId)?.stableClusterId ?? null,
          publicationName: a.publication_name,
          countryCode: a.country_code,
          languageCode: a.language_code,
        };
      }
      // A follow of the person's own words keeps them as its own headline too, which says nothing wrote the title.
      if (!from && input.label === undefined) subject.title = label;
      const { outcome, id } = await serially(async () => ({
        outcome: await actions().trackStoryWithProposal(subject, { label, searchText: text }),
        id: await tracked().findActiveTrackedId({ stableClusterId: subject.stableClusterId, articleId: subject.articleId || null, searchText: text }),
      }));
      if (outcome === 'skipped' || !id) throw failed();
      const grows = deps.hasAi()
        ? 'It grows each time Mera News reads the news.'
        : 'It grows only while Mera News reads the news, and reading needs an AI service: until one is set, nothing new is added.';
      return { id, state: outcome, hint: `${outcome === 'already' ? 'This story was already followed.' : 'Following this story.'} ${grows}` };
    },

    async unfollow(id) {
      const row = await story(id);
      if (!(await actions().deleteTrackedStoryById(row.id))) throw failed();
      return { removed: true };
    },

    async setKeepFor(id, keepFor) {
      if (!keep().isStoryKeepFor(keepFor)) throw bad("keepFor must be '2d', '1w', '1m' or 'always'.");
      const row = await story(id);
      // A shorter keep deletes the older articles at once, as in the app; bookmarked ones stay.
      if (!(await actions().setStoryKeepFor(row.id, keepFor))) throw failed();
      return { keepFor };
    },

    async removeArticle(id, articleId) {
      const row = await story(id);
      if (typeof articleId !== 'string' || !ID.test(articleId)) throw bad('articleId must be the id of an article on the story.');
      // A folded entry is one story to the person, so every copy goes, as in the app.
      const entry = (await entriesOf(row)).entries.find((e) => [e.head, ...e.copies].some((c) => c.articleId === articleId));
      if (!entry) throw new PodError('unknown_article', 'That article is not on the story.', 'call followed.get for the articles on it');
      const results = await Promise.all([entry.head, ...entry.copies].map((c) => actions().disownStoryMember(row.id, c.articleId)));
      if (results.some((ok) => !ok)) throw failed();
      return { removed: true };
    },
  };
}

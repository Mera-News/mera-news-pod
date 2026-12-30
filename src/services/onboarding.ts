// Onboarding as the Mera News app runs it, without its screens: every answer goes through the client's
// own onboarding modules, so a profile made here is the one the app would have made. The model tasks
// fall back as the app's do when there is no AI service. Nothing typed is ever logged.
import { randomUUID } from 'node:crypto';
import { firstValueFrom, type Observable } from 'rxjs';
import type { OnboardingCard, OnboardingCounts, OnboardingGroup, PodServices } from '../plugin-api';
import { client } from './client';
import { PodError } from './ledger';
import { GET_NEWS_PUBLISHERS, PUBLICATION_PROFILE, SEARCH_PUBLISHERS } from './onboarding-docs';
import { sentenceCase } from './ported/fact-page-model';
import { BY_IDS, PERSONA } from './stories';

type Slot = 'follow1' | 'follow2' | 'fact1' | 'fact2';
type Fact = { id: string; statement: string; questionnaireAttribute?: string | null; topicsStatus?: string | null; topicsUpdatedAt?: string | null; createdAt: string };
type Story = { id: string; llmHeadline: string | null; topicText: string | null; fallbackTitle: string; topicId: string | null; memberArticleIds: string[] | null; createdAt: Date; lastCheckedAt?: Date | null };
type Location = { role: string; city: string | null; provenance: string; countryCode: string; createdAt: Date };
type Article = {
  _id: string;
  title: string;
  title_en_internal_only?: string | null;
  title_en?: string | null;
  pubDate?: string | null;
  article_url?: string | null;
  image_url?: string | null;
  original_language_code?: string | null;
  publicationSource?: { publication_name?: string | null; country_code?: string | null } | null;
};
type Suggestion = { _id: string; title_en: string | null; title_original: string | null; article_url: string | null; image_url: string | null; publication_name: string | null; language_code: string | null; firstPubDate: string };
type Card = { kind: 'headline'; key: string; article: Article } | { kind: 'row'; key: string; suggestion: Suggestion };
type Group = Omit<OnboardingGroup, 'cards'> & { cards: Card[] };
type Page = { status: 'ready' | 'empty' | 'error'; articles: Article[] };
type Role = { landing: boolean; skillId: string | null; asTyped: boolean };
type Plan = { questionnaireAttribute: string | null; skillId: string | null; isReplace: boolean; acceptBlocked: boolean; canKeepBoth: boolean; keepBothOffered: boolean };
type Target = { statement: string; topicCount: number; attribute: string | null };
type Outlet = { id: string; name: string; countryCode: string };
type Publisher = { _id: string; name: string; country_code: string; country_name?: string | null; publicationSources?: { publication_name: string }[] };

const FEED_SYNC = 'feed-sync';
/** What the app's slots module keeps the pages' picks under; written only through `writeSlot`. */
const SLOTS_KEY = 'onboarding_pick_slots';
const HEADLINES_PER_GROUP = 5;
const FILL_PAGE = 40;
const SEARCH_PAGE = 20;
const STORY_CARDS = 20;
/** The news server refuses more ids than this in one request. */
const STORY_IDS = 50;
const MAX_CARDS_HELD = 50;
const MAX_FOLLOW = 80;
/** A story followed from its article takes the whole headline. */
export const MAX_HEADLINE = 500;
const MAX_FACT = 300;

const steps = () =>
  client<{
    ONBOARDING_STEPS: readonly string[];
    DOT_COUNT: number;
    isOnboardingStepId(v: unknown): boolean;
    resolveStep(step: string, counts: OnboardingCounts): string;
    firstUnmetStep(counts: OnboardingCounts): string;
  }>('onboarding-data/steps');
const progress = () =>
  client<{
    observeOnboardingCounts(): Observable<OnboardingCounts>;
    readOnboardingStep(isStep: (v: string) => boolean): Promise<string | null>;
    writeOnboardingStep(id: string): Promise<void>;
    clearOnboardingStep(): Promise<void>;
    isCountryRow(l: Location): boolean;
    isCountryStepFact(f: Fact, country: string | null): boolean;
    countryFactStatement(alpha2: string): string | null;
  }>('onboarding-data/progress');
const answers = () =>
  client<{
    saveOnboardingCountry(alpha2: string): Promise<void>;
    saveCountryFact(alpha2?: string, previousCode?: string | null): Promise<void>;
    factChoiceFor(statement: string, facts: { id: string; statement: string; attribute: string | null }[], reading: { typed: string; skillId?: string | null }): { attribute: string | null; replacesFactId: string | null };
    pickOnboardingFollow(slot: Slot, choice: { label: string; search: string }, previous: { label: string; search: string | null } | undefined): Promise<void>;
    followedStoryId(search: string): Promise<string | null>;
    takeBackOnboardingFact(id: string, home: { statement: string; attribute: string | null } | null): Promise<void>;
    confirmOnboardingFact(slot: Slot, factId: string, previousId?: string): Promise<void>;
  }>('onboarding-data/answers');
const ai = () =>
  client<{
    suggestFollowHints(input: { country: { code: string; name: string }; headlines: readonly string[]; world?: readonly string[] }, opts: { language: string }): Promise<string[] | null>;
    completeFollow(input: { typed: string; headline?: true; country: { code: string; name: string }; picked: readonly string[] }, opts: { language: string }): Promise<{ label: string; search: string; own?: true }[] | null>;
    cleanFact(
      input: { typed: string; country: { code: string; name: string; newsOnly?: boolean } },
      opts: { language: string },
    ): Promise<{ display: string; statement: string; skillId: string; part?: number; same?: boolean; ask?: { question: string; options: string[] } }[] | null>;
    followPool(countryCode: string, language: string, typing: boolean): Promise<readonly object[] | null>;
    namesFromPool(typed: string, pool: readonly object[]): { label: string; search: string }[];
  }>('onboarding-ai');
interface FollowOption { label: string; search: string; own?: true }
/** Names in today's headlines that finish the typed words, above Mera's own rows, as in the app. */
async function withNames(typed: string, rows: FollowOption[], country: string): Promise<FollowOption[]> {
  const pool = await ai().followPool(country, language(), true).catch(() => null);
  const names = pool ? ai().namesFromPool(typed, pool) : [];
  const same = (a: FollowOption, b: FollowOption) => a.label.trim().toLowerCase() === b.label.trim().toLowerCase();
  return [...rows.filter((r) => r.own), ...names, ...rows.filter((r) => !r.own && !names.some((n) => same(n, r)))];
}
const factService = () => client<{ getFacts(): Promise<Fact[]> }>('database/services/fact-service');
const settings = () => client<{ getSetting(key: string): Promise<string | null> }>('database/services/setting-service');
const language = () => client<{ useAppLanguageStore: { getState(): { appLanguage: string } } }>('stores/app-language-store').useAppLanguageStore.getState().appLanguage;
const alpha3Of = (alpha2: string) => client<{ alpha2ToAlpha3(a: string): string | null }>('explore/scopes').alpha2ToAlpha3(alpha2);
const countryEnglish = (alpha2: string) => {
  const alpha3 = alpha3Of(alpha2);
  return alpha3 ? client<{ getCountryName(a3: string): string }>('algorithms/country-utils').getCountryName(alpha3) : alpha2;
};
const normName = (s: string) => client<{ normalizePrefName(s: string): string }>('algorithms/publication-pref-level').normalizePrefName(s);
const prefs = () =>
  client<{
    getPublisherPrefLevel(names: readonly string[]): Promise<string>;
    setSourcePrefFromUi(target: { kind: 'publisher'; names: string[] }, level: string): Promise<{ applied: boolean }>;
  }>('database/services/publication-pref-ui-actions');
const sourceNames = () =>
  client<{
    fetchPublicationPrefNames(hints: { publisherId: string; publisherName?: string; rawName?: string }): Promise<string[]>;
    resolvePublicationPrefNames(hints: { publisherId: string; publisherName?: string }): Promise<string[]>;
    rememberPublisherSourceNames(publisherId: string, names: string[]): void;
  }>('database/services/publisher-source-names');

const bad = (message: string) => new PodError('bad_input', message, 'correct it and call again; nothing was changed');
const unknownFact = () => new PodError('unknown_fact', 'There is no fact with that id.', 'call onboarding.state or profile.get for the saved facts');
const writeFailed = () => new PodError('write_failed', 'The change could not be saved.', 'try again; if it keeps failing, restart the pod');
const text = (v: unknown, max: number, what: string) => {
  const t = typeof v === 'string' ? v.trim() : '';
  if (t.length < 1 || t.length > max) throw bad(`${what} must be 1 to ${max} characters.`);
  return t;
};
const id = (v: unknown, what: string) => {
  if (typeof v !== 'string' || !/^[\w.:-]{1,100}$/.test(v)) throw bad(`${what} is not a valid id.`);
  return v;
};
const https = (u: unknown) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : undefined);
/** A fact's start and end days: absent leaves them, null clears them, a day is YYYY-MM-DD. An end day already past is refused. */
export function checkDays(days: { startsAt?: string | null; endsAt?: string | null } | undefined): void {
  const { isEndDate } = client<{ isEndDate(v: unknown): boolean }>('news-harness/persona-management/fact-rules');
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const ok = (d: string | null | undefined) => d === undefined || d === null || isEndDate(d);
  if (!ok(days?.startsAt) || !ok(days?.endsAt) || (days?.endsAt && days.endsAt < today)) throw new PodError('bad_day', 'Pick a later day.', 'pass a day as YYYY-MM-DD, today or later');
}

/** A card as a page shows it: a headline and a link out, never any article text. */
function cardOf(c: Card): OnboardingCard {
  if (c.kind === 'headline') {
    const a = c.article;
    const en = a.title_en_internal_only || a.title_en;
    return {
      key: c.key,
      kind: c.kind,
      title: a.title,
      ...(en && en !== a.title ? { titleEn: en } : {}),
      link: a.article_url ?? '',
      publisher: a.publicationSource?.publication_name ?? '',
      publishedAt: a.pubDate ?? '',
      ...(https(a.image_url) ? { image: https(a.image_url) } : {}),
      language: a.original_language_code || 'und',
    };
  }
  const s = c.suggestion;
  const title = s.title_original || s.title_en || '';
  return {
    key: c.key,
    kind: c.kind,
    title,
    ...(s.title_en && s.title_en !== title ? { titleEn: s.title_en } : {}),
    link: s.article_url ?? '',
    publisher: s.publication_name ?? '',
    publishedAt: s.firstPubDate,
    ...(https(s.image_url) ? { image: https(s.image_url) } : {}),
    language: s.language_code || 'und',
  };
}

export function createOnboarding(news: PodServices['news']): { onboarding: PodServices['onboarding']; stop(): void } {
  // One example set per pod run, so a second fallback never draws different rows.
  const seed = Date.now() % 100000;
  const counts = () => firstValueFrom(progress().observeOnboardingCounts());
  const readSlots = async (): Promise<Partial<Record<Slot, string>>> => {
    const raw = await settings().getSetting(SLOTS_KEY);
    try {
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };
  const country = (code: string) => ({ code, name: countryEnglish(code) });

  // When the newest feed sync seen to finish had started, as the app's useSyncedFrom reads it.
  const { useSchedulerStore } = client<{
    useSchedulerStore: { getState(): Sched; subscribe(fn: (s: Sched) => void): () => void };
  }>('scheduler/scheduler-store');
  type Sched = { taskStartedAt: Record<string, number | null>; taskLastRun: Record<string, number | null> };
  const runOf = (s: Sched) => ({ start: s.taskStartedAt[FEED_SYNC] ?? null, lastRun: s.taskLastRun[FEED_SYNC] ?? null });
  let seen = { ...runOf(useSchedulerStore.getState()), syncedFrom: null as number | null };
  const unsubscribe = useSchedulerStore.subscribe((s) => {
    const now = runOf(s);
    if (now.start !== null && now.start !== seen.start) seen = { ...seen, start: now.start };
    else if (now.lastRun !== seen.lastRun) seen = { start: seen.start, lastRun: now.lastRun, syncedFrom: seen.start };
  });

  // A headline page that answered is kept per country and language; a failure is asked again next time.
  const pages = new Map<string, Promise<Page>>();
  const headlines = (alpha3: string | null): Promise<Page> => {
    const lang = language();
    const key = `${alpha3 ?? 'GLOBAL'}:${lang}`;
    let page = pages.get(key);
    if (!page) {
      const { ArticleService } = client<{ ArticleService: { getWorldHeadlines(c: string | null, o: { first: number; language: string }): Promise<{ headlines: { article: Article }[] }> } }>('article-service');
      page = ArticleService.getWorldHeadlines(alpha3, { first: HEADLINES_PER_GROUP, language: lang }).then(
        (p): Page => {
          const articles = p.headlines.map((h) => h.article).slice(0, HEADLINES_PER_GROUP);
          return { status: articles.length ? 'ready' : 'empty', articles };
        },
        (): Page => {
          pages.delete(key);
          return { status: 'error', articles: [] };
        },
      );
      pages.set(key, page);
    }
    return page;
  };

  /** The news groups the app's useOnboardingNews builds, from the same rows. */
  const groups = async (): Promise<Group[]> => {
    const { isCountryRow, isCountryStepFact } = progress();
    const { getAll } = client<{ getAll(): Promise<Location[]> }>('database/services/location-service');
    const { observeActive } = client<{ observeActive(): Observable<Story[]> }>('database/services/tracked-story-service');
    const { loadSuggestions } = client<{ loadSuggestions(): Promise<Suggestion[]> }>('database/services/article-suggestion-reads');
    const [locations, facts, stories, suggestions] = await Promise.all([getAll(), factService().getFacts(), firstValueFrom(observeActive()), loadSuggestions()]);
    const row = locations.find(isCountryRow) ?? locations.find((l) => l.role === 'home');
    const home = row ? { code: row.countryCode.toUpperCase(), createdAt: row.createdAt.getTime() } : null;
    const [world, countryPage] = await Promise.all([headlines(null), home ? headlines(alpha3Of(home.code) ?? home.code) : null]);
    const readyAt = (f: Fact) => (f.topicsStatus === 'done' ? Date.parse(f.topicsUpdatedAt ?? f.createdAt) : f.topicsStatus === 'error' ? Date.parse(f.createdAt) : null);
    const { buildOnboardingNewsGroups } = client<{ buildOnboardingNewsGroups(input: unknown): Group[] }>('onboarding-data/news-groups');
    return buildOnboardingNewsGroups({
      world,
      country: home && countryPage ? { ...countryPage, createdAt: home.createdAt, subject: home.code } : null,
      suggestions,
      facts: facts
        .filter((f) => !isCountryStepFact(f, home?.code ?? null))
        .map((f) => ({ id: f.id, statement: f.statement, createdAt: Date.parse(f.createdAt), topicsReadyAt: readyAt(f) })),
      stories: stories.map((s) => ({ id: s.id, label: s.llmHeadline || s.topicText || s.fallbackTitle, topicId: s.topicId, memberIds: s.memberArticleIds ?? [], createdAt: s.createdAt.getTime(), checkedAt: s.lastCheckedAt?.getTime() ?? null })),
      now: Date.now(),
      syncedFrom: seen.syncedFrom,
    });
  };

  /** What a followed story is searched by, which its label can shorten. */
  const searchWords = async (storyId: string, label: string) => {
    const { getTrackedStoryById } = client<{ getTrackedStoryById(id: string): Promise<Story | null> }>('database/services/tracked-story-service');
    return (await getTrackedStoryById(storyId).catch(() => null))?.topicText || label;
  };

  const starred = async (publisherId: string, name: string) => {
    try {
      const names = await sourceNames().resolvePublicationPrefNames({ publisherId, publisherName: name });
      return (await prefs().getPublisherPrefLevel(names)) === 'prioritised';
    } catch {
      return false;
    }
  };
  const query = async <T>(q: string, operationName: string, variables: object): Promise<T | null> => {
    const reply = await news.graphql({ query: q, operationName, variables });
    return Array.isArray(reply) || reply.errors?.length ? null : ((reply.data as T) ?? null);
  };

  // A story just followed, asked for by itself: its own read waits until the read under way has rated
  // every article it found, which can take minutes. Kept per story; a failure is asked again next time.
  const previews = new Map<string, Promise<Card[]>>();
  const previewOf = (storyId: string, words: string): Promise<Card[]> => {
    let cards = previews.get(storyId);
    if (!cards) {
      cards = searchStory(words);
      previews.set(storyId, cards);
      cards.catch(() => previews.delete(storyId));
    }
    return cards.catch(() => []);
  };
  const searchStory = async (words: string): Promise<Card[]> => {
    type Found = { topicResults: { articleIds: string[]; matchMeta?: { articleId: string; stableClusterId?: string | null }[] | null }[] };
    // The same strict match the read asks for a followed story.
    const asked = await query<{ articleIdsForPersona: Found }>(PERSONA, 'GetArticleIdsForPersona', { query: { limitPerTopic: STORY_IDS, topics: [{ text: words, strictMatch: true }] } });
    const topic = asked?.articleIdsForPersona.topicResults[0];
    if (!topic) throw new Error('no answer');
    if (!topic.articleIds.length) return [];
    const got = await query<{ articlesForTopicsByIds: { articles: (Article & { language_code?: string | null; publication_name?: string | null })[] } }>(BY_IDS, 'GetArticlesForTopicsByIds', { articleIds: topic.articleIds });
    if (!got) throw new Error('no answer');
    const storyOf = new Map((topic.matchMeta ?? []).map((m) => [m.articleId, m.stableClusterId]));
    const shown = new Set<string>();
    return got.articlesForTopicsByIds.articles
      .sort((a, b) => (Date.parse(b.pubDate ?? '') || 0) - (Date.parse(a.pubDate ?? '') || 0))
      .filter((a) => {
        const key = storyOf.get(a._id) ?? a._id;
        return !shown.has(key) && shown.add(key);
      })
      .slice(0, STORY_CARDS)
      .map((a) => ({ kind: 'headline', key: `headline:${a._id}`, article: { ...a, original_language_code: a.language_code, publicationSource: { publication_name: a.publication_name } } }));
  };

  // Rows once shown stay for their country and language; the model is asked once per key.
  const hot = new Map<string, Promise<{ rows: string[]; fromMera: boolean }>>();
  const examples = (lang: string) => ({ rows: lang === 'en' ? client<{ sampleStories(seed: number): string[] }>('chat-session/cards/chat-samples').sampleStories(seed) : [], fromMera: false });
  // An outlet name looked up by profile, kept as null for a miss so it is not asked twice.
  const found = new Map<string, Outlet | null>();
  const cards = new Map<string, { options: string[]; landing: { attribute: string | null; replacesFactId: string | null }; plans: Plan[]; replaces: Target | null }>();
  const replaced = new Map<string, { statement: string; attribute: string | null }>();
  const fact = async (factId: unknown) => {
    const f = (await factService().getFacts()).find((x) => x.id === factId);
    if (!f) throw unknownFact();
    return f;
  };

  const onboarding: PodServices['onboarding'] = {
    async state() {
      const { isOnboardingDone } = client<{ isOnboardingDone(): Promise<boolean> }>('onboarding-data/done');
      const { ONBOARDING_STEPS, DOT_COUNT, isOnboardingStepId, resolveStep, firstUnmetStep } = steps();
      const [done, now, stored, slots] = await Promise.all([isOnboardingDone(), counts(), progress().readOnboardingStep(isOnboardingStepId), readSlots()]);
      return {
        done,
        step: stored ? resolveStep(stored, now) : firstUnmetStep(now),
        counts: now,
        slots,
        steps: ONBOARDING_STEPS.filter((s) => s !== 'notifications'),
        dotCount: DOT_COUNT,
        samples: client<{ sampleProfile(seed: number): string[] }>('chat-session/cards/chat-samples').sampleProfile(seed),
      };
    },

    async start() {
      await client<{ markOnboardingStarted(): Promise<void> }>('onboarding-data/done').markOnboardingStarted();
      client<{ startOnboardingBackgroundWork(userId: string): void }>('onboarding-data/background').startOnboardingBackgroundWork('local');
      return onboarding.state();
    },

    async go(step) {
      if (!steps().isOnboardingStepId(step)) throw bad('That is not an onboarding step.');
      await progress().writeOnboardingStep(step);
      return onboarding.state();
    },

    async finish() {
      const { markOnboardingDone } = client<{ markOnboardingDone(): Promise<void> }>('onboarding-data/done');
      await markOnboardingDone();
      await progress().clearOnboardingStep();
      const { AppScheduler } = client<{ AppScheduler: { trigger(name: string, a: undefined, o: { bypassDebounce: boolean }): Promise<string> } }>('scheduler/AppScheduler');
      await AppScheduler.trigger(FEED_SYNC, undefined, { bypassDebounce: true }).catch(() => undefined);
      return { done: true };
    },

    async countries(q, region) {
      const lang = language();
      const { searchSourceCountries, localizedCountryName } = client<{
        searchSourceCountries(q: string, lang: string): { alpha2: string; alpha3: string; name: string }[];
        localizedCountryName(alpha3: string, lang: string): string;
      }>('algorithms/country-search');
      const typed = typeof q === 'string' ? q.trim().slice(0, 80) : '';
      if (!typed && typeof region === 'string' && /^[A-Z]{2}$/.test(region)) {
        const alpha3 = alpha3Of(region);
        return { countries: alpha3 ? [{ alpha2: region, alpha3, name: localizedCountryName(alpha3, lang) }] : [] };
      }
      return { countries: searchSourceCountries(typed, lang) };
    },

    async saveCountry(alpha2) {
      const code = typeof alpha2 === 'string' ? alpha2.trim().toUpperCase() : '';
      if (!/^[A-Z]{2}$/.test(code) || !progress().countryFactStatement(code)) throw bad('That is not a country code.');
      const previous = (await counts()).country;
      try {
        await answers().saveOnboardingCountry(code);
        // The client leaves the home fact to the host once Mera AI access begins; a pod always has it.
        await answers().saveCountryFact(code, previous);
      } catch {
        throw writeFailed();
      }
      return { counts: await counts() };
    },

    async news() {
      const all = await Promise.all(
        (await groups()).map(async (g): Promise<Group> => {
          if (g.kind !== 'follow' || g.status !== 'loading' || g.cards.length || !g.storyId || !g.subject) return g;
          const cards = await previewOf(g.storyId, await searchWords(g.storyId, g.subject));
          return cards.length ? { ...g, status: 'ready', cards } : g;
        }),
      );
      return { groups: all.map((g) => ({ ...g, cards: g.cards.map(cardOf) })) };
    },

    async hotTopics() {
      const lang = language();
      const code = (await counts()).country;
      const key = `${code ?? ''}|${lang}`;
      let rows = hot.get(key);
      if (!rows) {
        // Held before the first await, so a second call at once waits on this ask instead of making its own.
        rows = (async () => {
          if (!code) return examples(lang);
          const all = await groups();
          const { hotTopicHeadlines } = client<{ hotTopicHeadlines(g: Group[], kind: 'world' | 'country'): string[] }>('onboarding-data/hot-topics');
          const titles = hotTopicHeadlines(all, 'country');
          // The headline pages are awaited, so no headlines here means none came: the examples.
          if (!titles.length) return examples(lang);
          const answer = await ai().suggestFollowHints({ country: country(code), headlines: titles, world: hotTopicHeadlines(all, 'world') }, { language: lang });
          return answer?.length ? { rows: answer, fromMera: true } : examples(lang);
        })();
        hot.set(key, rows);
        // A failed read is asked again next time.
        rows.catch(() => hot.delete(key));
      }
      return { ...(await rows), loading: false };
    },

    async completeFollow(typed, { headline = false } = {}) {
      const words = text(typed, headline ? MAX_HEADLINE : MAX_FOLLOW, 'The story');
      const { lookupFollowCache, storeFollowCache } = client<{
        lookupFollowCache(t: string): { label: string; search: string; own?: true }[] | null;
        storeFollowCache(t: string, rows: { label: string; search: string; own?: true }[]): void;
      }>('onboarding-data/follow-cache');
      const own = [{ label: words, search: words, own: true as const }];
      const code = (await counts()).country;
      const cached = headline ? null : lookupFollowCache(words);
      if (cached) return { options: code ? await withNames(words, cached, code) : cached };
      if (!code) return { options: own };
      const { observeActive } = client<{ observeActive(): Observable<Story[]> }>('database/services/tracked-story-service');
      const picked = (await firstValueFrom(observeActive())).map((s) => s.topicText ?? (s.fallbackTitle || s.llmHeadline || ''));
      const rows = await ai().completeFollow({ typed: words, ...(headline && { headline: true as const }), country: country(code), picked }, { language: language() });
      if (!rows) return { options: own };
      if (headline) return { options: rows };
      storeFollowCache(words, rows);
      return { options: await withNames(words, rows, code) };
    },

    async follow(slot, choice) {
      if (slot !== 'follow1' && slot !== 'follow2') throw bad('slot must be follow1 or follow2.');
      const label = text(choice?.label, MAX_FOLLOW, 'The label');
      const search = text(choice?.search, MAX_FOLLOW, 'The search');
      const held = (await readSlots())[slot];
      const { getTrackedStoryById } = client<{ getTrackedStoryById(id: string): Promise<Story | null> }>('database/services/tracked-story-service');
      const story = held ? await getTrackedStoryById(held).catch(() => null) : null;
      const previous = story ? { label: story.fallbackTitle || story.topicText || story.llmHeadline || '', search: story.topicText } : undefined;
      try {
        await answers().pickOnboardingFollow(slot, { label, search }, previous);
        const storyId = await answers().followedStoryId(search);
        if (!storyId) throw new Error('not followed');
        return { storyId };
      } catch {
        throw new PodError('follow_failed', 'The story could not be followed.', 'try again, or pick another story');
      }
    },

    async factCard(typed) {
      const words = text(typed, MAX_FACT, 'The fact');
      const { factChoiceFor } = answers();
      const { factCardPlan, readReplaceTarget } = client<{
        factCardPlan(input: { role: Role | undefined; hostAttribute: string | null; topicSkillId: string | null; replacesFactId: string | null; replaces: Target | null }): Plan;
        readReplaceTarget(factId: string): Promise<Target | null>;
      }>('chat-session/cards/fact-card-plan');
      // As the app's fact readings: the home country when there is one; else the news country, which says nothing about where they live.
      const home = await client<{ readOwnCountry(): Promise<string | null> }>('database/services/location-service').readOwnCountry().catch(() => null);
      const code = home ?? (await counts()).country;
      const versions = code ? ((await ai().cleanFact({ typed: words, country: { ...country(code), ...(home ? {} : { newsOnly: true }) } }, { language: language() })) ?? []) : [];
      // Only the first fact of a text that held several; the rest are typed again.
      const readings = versions.filter((v) => !v.part);
      const split = readings.length < versions.length;
      const same = !split && readings.some((v) => v.same);
      const stored = (await factService().getFacts())
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((f) => ({ id: f.id, statement: f.statement, attribute: f.questionnaireAttribute ?? null }));
      // Mera's readings, then the words as written, each once; left out when Mera says a reading means the same.
      const options = [...new Set([...readings.map((v) => v.statement), ...(same ? [] : [sentenceCase(words)])])];
      const top = readings[0];
      const readingFor = (statement: string) => readings.find((v) => v.statement === statement);
      const lands = (statement: string, skillId?: string) => factChoiceFor(statement, stored, { typed: words, skillId }).attribute !== null;
      // The typed words are a home too when every reading of them is one (their words may not be English).
      const allHome = !split && readings.length > 0 && readings.every((v) => lands(v.statement, v.skillId));
      const roles: Role[] = options.map((o) => {
        const reading = readingFor(o);
        if (reading) return { landing: lands(o, reading.skillId), skillId: reading.skillId, asTyped: false };
        if (readings.length === 0) return { landing: lands(o), skillId: null, asTyped: true };
        return { landing: allHome, skillId: allHome ? top.skillId : null, asTyped: true };
      });
      const homeRow = roles.findIndex((r) => r.landing);
      const landing =
        homeRow === -1 ? { attribute: null, replacesFactId: null } : factChoiceFor(options[homeRow], stored, { typed: words, skillId: roles[homeRow].skillId ?? undefined });
      // A failed read keeps the replace blocked, as the card does.
      const replaces = landing.replacesFactId ? await readReplaceTarget(landing.replacesFactId).catch(() => null) : null;
      const plans = options.map((_, i) =>
        factCardPlan({ role: roles[i], hostAttribute: landing.attribute, topicSkillId: top?.skillId ?? null, replacesFactId: landing.replacesFactId, replaces }),
      );
      const cardId = randomUUID();
      cards.set(cardId, { options, landing, plans, replaces });
      if (cards.size > MAX_CARDS_HELD) cards.delete(cards.keys().next().value!);
      const { eventWindow, weekBefore, isTravelAttribute } = client<{
        eventWindow(statement: string, fact: { endsAt: null; travel: boolean }, now: number): { firstDay: string | null; endsAt: string | null };
        weekBefore(day: string, now: number): string | null;
        isTravelAttribute(a: string | null): boolean;
      }>('news-harness/persona-management/fact-rules');
      const { firstDay, endsAt } = eventWindow(options[0], { endsAt: null, travel: isTravelAttribute(landing.attribute) }, Date.now());
      const days = { startsAt: firstDay, weekBefore: firstDay ? weekBefore(firstDay, Date.now()) : null, endsAt };
      return { cardId, options, roles, topSkillId: top?.skillId ?? null, plans, replaces, ask: top?.ask ?? null, days };
    },

    async addFact(cardId, option, mode, days) {
      const card = typeof cardId === 'string' ? cards.get(cardId) : undefined;
      if (!card) throw new PodError('unknown_card', 'That fact card is no longer held.', 'ask for the fact card again');
      if (!Number.isInteger(option) || option < 0 || option >= card.options.length) throw bad('option must be the index of one of the card options.');
      if (mode !== 'replace-or-add' && mode !== 'keep-both') throw bad('mode must be replace-or-add or keep-both.');
      const plan = card.plans[option];
      if (plan.acceptBlocked || (mode === 'keep-both' && !plan.keepBothOffered)) throw bad('This card cannot be saved that way.');
      const { commitFactCard } = client<{
        commitFactCard(input: object): Promise<{ resolution: { outcome: string; factId: string | null; statement: string; replaced?: { statement: string; attribute: string | null } } }>;
      }>('chat-session/cards/fact-card-plan');
      checkDays(days);
      const before = new Set((await factService().getFacts()).map((f) => f.id));
      let resolution;
      try {
        ({ resolution } = await commitFactCard({
          statement: card.options[option],
          questionnaireAttribute: plan.questionnaireAttribute,
          replacesFactId: card.landing.replacesFactId,
          isReplace: plan.isReplace,
          skillId: plan.skillId,
          mode,
          replaces: card.replaces,
        }));
      } catch {
        throw writeFailed();
      }
      if (!resolution.factId) throw writeFailed();
      if (resolution.replaced) replaced.set(resolution.factId, resolution.replaced);
      const { setFactStartsAt, setFactEndsAt } = client<{ setFactStartsAt(id: string, day: string | null): Promise<void>; setFactEndsAt(id: string, day: string | null): Promise<void> }>(
        'database/services/fact-expiry',
      );
      try {
        // The end first: the client keeps a start at or before it.
        if (days?.endsAt !== undefined) await setFactEndsAt(resolution.factId, days.endsAt);
        if (days?.startsAt !== undefined) await setFactStartsAt(resolution.factId, days.startsAt);
      } catch {
        // Without its days the fact would last for good, and a second try would add it twice.
        // The client answers with the old fact when the person already had these words: that one stays.
        if (!before.has(resolution.factId)) await answers().takeBackOnboardingFact(resolution.factId, resolution.replaced ?? null);
        replaced.delete(resolution.factId);
        throw writeFailed();
      }
      return { outcome: resolution.outcome as 'added' | 'kept-both' | 'replaced', factId: resolution.factId, statement: resolution.statement };
    },

    async takeBackFact(factId) {
      const key = id(factId, 'factId');
      await answers().takeBackOnboardingFact(key, replaced.get(key) ?? null);
      replaced.delete(key);
      return { removed: true };
    },

    async confirmFact(slot, factId) {
      if (slot !== 'fact1' && slot !== 'fact2') throw bad('slot must be fact1 or fact2.');
      const f = await fact(factId);
      try {
        await answers().confirmOnboardingFact(slot, f.id, (await readSlots())[slot]);
      } catch {
        throw writeFailed();
      }
      return { confirmed: true };
    },

    async topics(factId) {
      const f = await fact(factId);
      const { getByFact } = client<{ getByFact(id: string): Promise<{ id: string; text: string; status: string; pendingDeleteAt: number | null }[]> }>('database/services/topic-service');
      const rows = (await getByFact(f.id)).filter((t) => t.status === 'active' && t.pendingDeleteAt == null);
      return { status: (f.topicsStatus ?? 'done') as 'pending' | 'done' | 'error', topics: rows.map((t) => ({ id: t.id, text: t.text })) };
    },

    async removeTopic(topicId) {
      const key = id(topicId, 'topicId');
      try {
        await client<{ deleteTopicWithDecline(id: string): Promise<unknown> }>('database/services/topic-decline-service').deleteTopicWithDecline(key);
      } catch {
        throw writeFailed();
      }
      return { removed: true };
    },

    async undoRemoveTopic(topicId) {
      const key = id(topicId, 'topicId');
      return { undone: await client<{ undoPendingDelete(id: string): Promise<boolean> }>('database/services/topic-decline-service').undoPendingDelete(key) };
    },

    async moreTopics(factId, skillId) {
      const f = await fact(factId);
      const { generateMoreAndWait } = client<{ generateMoreAndWait(id: string, statement: string, o: { skillId?: string }): Promise<{ added: number }> }>('database/services/topic-planning-service');
      try {
        return { added: (await generateMoreAndWait(f.id, f.statement, typeof skillId === 'string' ? { skillId } : {})).added };
      } catch {
        throw writeFailed();
      }
    },

    async retryTopics(factId, skillId) {
      const f = await fact(factId);
      const { retryTopicGeneration } = client<{ retryTopicGeneration(id: string, statement: string, skillId?: string): Promise<void> }>('chat-tools/tool-handlers');
      await retryTopicGeneration(f.id, f.statement, typeof skillId === 'string' ? skillId : undefined);
      return { retrying: true };
    },

    async outlets() {
      try {
        const lang = language();
        const { baseLang } = client<{ baseLang(l: string | null | undefined): string | null }>('algorithms/geo-language-priority');
        const { seedNames, orderOutlets, OUTLET_CAP } = client<{
          seedNames(g: Group[], base: string | null): { name: string; country: string | null }[];
          orderOutlets(names: string[], known: Map<string, Outlet>, fill: Publisher[], base: string | null): Outlet[];
          OUTLET_CAP: number;
        }>('onboarding-data/outlets');
        const base = baseLang(lang);
        const [all, code] = [await groups(), (await counts()).country];
        const alpha3 = code ? (alpha3Of(code) ?? code) : null;
        const fill = alpha3
          ? ((await query<{ newsPublishers: { newsPublishers: Publisher[] } }>(GET_NEWS_PUBLISHERS, 'GetNewsPublishers', { countryCode: alpha3, first: FILL_PAGE }))?.newsPublishers.newsPublishers ?? [])
          : [];
        for (const p of fill) sourceNames().rememberPublisherSourceNames(p._id, (p.publicationSources ?? []).map((s) => s.publication_name));
        const seeds = seedNames(all, base);
        const inFill = new Set(fill.map((p) => normName(p.name)));
        for (const s of seeds) {
          const key = normName(s.name);
          if (!s.country || inFill.has(key) || found.has(key) || s.name.trim().length < 2) continue;
          if (found.size >= OUTLET_CAP) break;
          found.set(key, null);
          const data = await query<{ publicationProfile: { newsPublisherId: string; name: string; countryCode: string; sourceNames: string[] } | null }>(PUBLICATION_PROFILE, 'PublicationProfile', { name: s.name.trim(), countryCode: s.country });
          const p = data?.publicationProfile;
          if (!p?.newsPublisherId || !p.name) continue;
          sourceNames().rememberPublisherSourceNames(p.newsPublisherId, p.sourceNames ?? []);
          found.set(key, { id: p.newsPublisherId, name: p.name, countryCode: p.countryCode });
        }
        const known = new Map<string, Outlet>();
        for (const p of fill) known.set(normName(p.name), { id: p._id, name: p.name, countryCode: p.country_code });
        for (const [k, o] of found) if (o) known.set(k, o);
        const outlets = orderOutlets(seeds.map((s) => s.name), known, fill, base);
        return { outlets: await Promise.all(outlets.map(async (o) => ({ ...o, starred: await starred(o.id, o.name) }))), loading: all.some((g) => g.status === 'loading') };
      } catch {
        return { outlets: [], loading: false };
      }
    },

    async searchSources(q) {
      const words = typeof q === 'string' ? q.trim() : '';
      if (words.length < 2 || words.length > 200) throw bad('The search must be 2 to 200 characters.');
      const data = await query<{ searchPublishers: { publishers: Publisher[] } }>(SEARCH_PUBLISHERS, 'SearchPublishers', { query: words, first: SEARCH_PAGE });
      const hits = data?.searchPublishers.publishers ?? [];
      return {
        publishers: await Promise.all(
          hits.map(async (p) => ({ id: p._id, name: p.name, countryCode: p.country_code, countryName: p.country_name ?? null, starred: await starred(p._id, p.name) })),
        ),
      };
    },

    async toggleSource(source) {
      const publisherId = id(source?.publisherId, 'publisherId');
      const name = text(source?.name, 200, 'The name');
      let now: boolean;
      try {
        const names = await sourceNames().fetchPublicationPrefNames({ publisherId, publisherName: name, rawName: name });
        const was = await prefs().getPublisherPrefLevel(names);
        now = was !== 'prioritised';
        const result = await prefs().setSourcePrefFromUi({ kind: 'publisher', names }, now ? 'prioritised' : 'none');
        if (!result.applied) throw new Error('not applied');
      } catch {
        throw writeFailed();
      }
      return { starred: now, counts: await counts() };
    },
  };

  return {
    onboarding,
    stop() {
      unsubscribe();
      // Ends the network watch the background work may hold.
      client<{ __resetOnboardingBackgroundForTests(): void }>('onboarding-data/background').__resetOnboardingBackgroundForTests();
    },
  };
}

// The facts as the Mera News app's Profile and fact page show them: the same selector as its Feed, the
// same numbers, and each edit through the client's own function. Reading never writes.
import { firstValueFrom, type Observable } from 'rxjs';
import type { FactCard, FactEdit, FactPage, PodServices } from '../plugin-api';
import { alpha2Of, type AreaDeps } from './area';
import { factStatements, pickOf, viewContext, type ReaderContext, type SuggestionRow } from './article-view';
import { readCardStates } from './card-state';
import { client } from './client';
import { PodError } from './ledger';
import { checkDays } from './onboarding';
import { factProgress } from './ported/fact-progress';
import { factStats, type StatsStory } from './ported/fact-stats';
import { factWork, neverBack, type RelevanceRun } from './ported/fact-work';
import { sentenceCase, shownStories, storiesPerTopic, type Story } from './ported/fact-page-model';
import { cleanTopicTexts } from './profile';
import { serial } from './serial';

interface Fact {
  id: string;
  statement: string;
  createdAt: string;
  questionnaireAttribute?: string | null;
  topicsStatus?: string | null;
  topicsUpdatedAt?: string | null;
  metadata?: (Record<string, unknown> & { topics?: unknown[]; topics_settled?: boolean; topics_empty_since?: number }) | null;
}
type Row = SuggestionRow & StatsStory & { relevance: number; storyKey?: string | null; matchedTopics?: { topicId: string | null; text: string }[] };
interface FactRow {
  factId: string;
  groups: Story<Row>[];
  discarded?: Story<Row>[];
}
interface Topic {
  id: string;
  text: string;
  weight: number;
  status: string;
  pendingDeleteAt: number | null;
}
type Suppression = { id: string; pattern: string };
type Runs = { taskStartedAt: Record<string, number | null>; taskCurrentStatus: Record<string, string | undefined>; taskLastRun: Record<string, number | null> };

const SYNC = 'feed-sync';

const factService = () =>
  client<{
    getFacts(): Promise<Fact[]>;
    setFactFeedLevel(id: string, level: string): Promise<void>;
    factFeedLevel(metadata: unknown): FactCard['level'];
    setFactPlaces(id: string, places: string[], by: 'user'): Promise<unknown>;
    setFactTopicsAuto(id: string, on: boolean): Promise<void>;
    isFactTopicsAuto(fact: Fact): boolean;
  }>('database/services/fact-service');
const expiry = () =>
  client<{
    factStartsAt(f: Fact): string | null;
    factEndsAt(f: Fact): string | null;
    isFactWaiting(f: Fact): boolean;
    setFactStartsAt(id: string, day: string | null): Promise<void>;
    setFactEndsAt(id: string, day: string | null): Promise<void>;
  }>('database/services/fact-expiry');
const topicService = () =>
  client<{
    getByFact(factId: string): Promise<Topic[]>;
    getAllTopicSnapshots(): Promise<{ factId: string | null; status: string; weight: number; lastSignalAtMs: number | null }[]>;
    createTopics(rows: { factId: string; text: string; weight: number }[]): Promise<unknown>;
    normalizeTopicText(text: string): string;
    reactivate(id: string): Promise<void>;
    retire(id: string): Promise<void>;
  }>('database/services/topic-service');
const declines = () =>
  client<{
    listDeclinedTopics(): Observable<{ id: string; text: string; sourceFactId: string | null }[]>;
    recordDecline(text: string, factId: string): Promise<unknown>;
    removeDecline(id: string): Promise<void>;
  }>('database/services/topic-decline-service');
const suppressions = () =>
  client<{
    getActive(): Promise<Suppression[]>;
    addSuppression(input: { pattern: string; keywords: string[]; strength: number; source: 'user'; expiresAt: null }): Promise<unknown>;
    retireSuppression(id: string): Promise<void>;
  }>('database/services/suppression-service');
const places = () =>
  client<{ factPlaces(f: Fact): string[]; parsePlace(p: string): { level: string; country?: string } | null; placeLabel(p: string): string | null; PLACE_GLOBAL: string }>(
    'news-harness/persona-management/fact-places',
  );
const rules = () =>
  client<{
    eventWindow(statement: string, fact: { endsAt: string | null; travel: boolean }, now: number): { firstDay: string | null };
    weekBefore(day: string, now: number): string | null;
    isTravelAttribute(a: string | null | undefined): boolean;
  }>('news-harness/persona-management/fact-rules');
const primary = (statement: string) => client<{ primaryStatement(s: string): string }>('stores/fact-rows-selector').primaryStatement(statement);
const alpha3Of = (alpha2: string) => client<{ alpha2ToAlpha3(a: string): string | null }>('explore/scopes').alpha2ToAlpha3(alpha2);

/** A stored place as the page removes it: a country by its alpha-3, anything else by its stored value. */
function placeOf(stored: string): { id: string; label: string } {
  const p = places().parsePlace(stored);
  const alpha3 = p?.level === 'country' && p.country ? alpha3Of(p.country) : null;
  return { id: alpha3 ?? stored, label: places().placeLabel(stored) ?? stored };
}

const readReader = () => client<{ loadUserGeoLanguageContext(): Promise<ReaderContext | null> }>('user-context/user-geo-language-context').loadUserGeoLanguageContext();
const unknownFact = () => new PodError('unknown_fact', 'This fact is no longer saved.', 'call facts.cards for the saved facts');

export function createFacts(deps: AreaDeps): { facts: PodServices['facts']; clear?(): void; stop?(): void } {
  const scheduler = client<{ useSchedulerStore: { getState(): Runs; subscribe(fn: (s: Runs, prev: Runs) => void): () => void } }>('scheduler/scheduler-store').useSchedulerStore;
  // The scheduler keeps only a run's end, so its start is noted as each run ends (the app's use-feed-runs).
  let runs: { doneStart: number | null; missedStart: number | null } = { doneStart: null, missedStart: null };
  const unsubscribe = scheduler.subscribe((s, prev) => {
    const start = prev.taskStartedAt[SYNC];
    // No status: a reservation dropped or a stale flag cleared, so no run ended.
    if (start == null || s.taskStartedAt[SYNC] != null || s.taskCurrentStatus[SYNC] == null) return;
    runs = s.taskLastRun[SYNC] !== prev.taskLastRun[SYNC] ? { doneStart: start, missedStart: null } : { ...runs, missedStart: start };
  });
  // The furthest each fact's bar has been in the run it was in.
  const furthest = new Map<string, { run: string; share: number }>();

  /** One pass over the database: every fact in Profile order with its card, and the Feed's fact rows. */
  async function read(reader: ReaderContext | null) {
    const [facts, snapshots, suggestions, cardStates, opened, topicRows] = await Promise.all([
      factService().getFacts(),
      client<{ loadSectionSnapshots(): Promise<unknown> }>('stores/section-snapshots').loadSectionSnapshots(),
      client<{ loadSuggestions(): Promise<Row[]> }>('database/services/article-suggestion-reads').loadSuggestions(),
      readCardStates(),
      client<{ getOpenedSeenBreakdown(): Promise<{ articleIds: Set<string> }> }>('database/services/story-impression-service').getOpenedSeenBreakdown(),
      topicService().getAllTopicSnapshots(),
    ]);
    const { buildReadSnapshot, isReadStory } = client<{ buildReadSnapshot(states: unknown, opened: Set<string>, rows: Row[]): unknown; isReadStory(s: unknown, read: unknown): boolean }>(
      'feed-ordering/read-snapshot',
    );
    const seen = buildReadSnapshot(cardStates, opened.articleIds, suggestions);
    const { DEFAULT_HARNESS_CONFIG } = client<{ DEFAULT_HARNESS_CONFIG: unknown }>('news-harness/core/config');
    const { buildFactRows } = client<{ buildFactRows(...args: unknown[]): { rows: FactRow[] } }>('stores/fact-rows-selector');
    const rows = new Map(
      buildFactRows(suggestions, snapshots, opened.articleIds, Date.now(), DEFAULT_HARNESS_CONFIG, reader, null, seen, {
        includeReasonPending: true,
        includeUnscored: true,
        withDiscarded: true,
      }).rows.map((r) => [r.factId, r]),
    );
    const { isHomeEntry } = client<{ isHomeEntry(e: { statement: string; questionnaire_attribute: string }): boolean }>('mera-harness/core/fact-normalise');
    const home = (f: Fact) => isHomeEntry({ statement: f.statement, questionnaire_attribute: f.questionnaireAttribute ?? '' });
    facts.sort((a, b) => Number(home(b)) - Number(home(a)) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));

    const { useForYouStore } = client<{ useForYouStore: { getState(): { relevanceRun: RelevanceRun | null; reasonsInFlightIds: Set<string> } } }>('stores/for-you-store');
    const { relevanceRun, reasonsInFlightIds } = useForYouStore.getState();

    const card = (fact: Fact): FactCard => {
      const row = rows.get(fact.id);
      const stories = row?.groups.map((g) => g.data) ?? [];
      const own = topicRows.filter((t) => t.factId === fact.id);
      const topics = own.filter((t) => t.status === 'active' && t.weight > 0).length;
      const signal = Math.max(0, ...own.map((t) => t.lastSignalAtMs ?? 0)) || null;
      const stats = factStats(stories, (s) => isReadStory(s, seen), signal);
      const hadStory = stats.lastNewMs !== null || stories.length + (row?.discarded?.length ?? 0) > 0;
      const waiting = expiry().isFactWaiting(fact);
      const sched = scheduler.getState();
      const meta = fact.metadata;
      const hasTopics = !!meta?.topics?.length || topics > 0;
      let step: FactCard['step'] = waiting
        ? null
        : factProgress({
            topicsStatus: fact.topicsStatus,
            topicsUpdatedAt: fact.topicsUpdatedAt,
            createdAt: fact.createdAt,
            hasTopics,
            settled: !!meta?.topics_settled,
            emptyTopics: meta?.topics_empty_since != null,
            hadStory,
            running: sched.taskCurrentStatus[SYNC] === 'running',
            lastRun: sched.taskLastRun[SYNC] ?? null,
            doneStart: runs.doneStart,
            missedStart: runs.missedStart,
          });
      const work = neverBack(
        furthest,
        fact.id,
        relevanceRun?.runKey ?? '',
        factWork({
          progress: step,
          ids: [...(row?.groups ?? []), ...(row?.discarded ?? [])].flatMap((g) => [g.data._id, ...g.members.map((m) => m._id)]),
          run: relevanceRun,
          writing: reasonsInFlightIds,
          syncStartedAt: sched.taskStartedAt[SYNC] ?? null,
          topicsAt: Date.parse((fact.topicsStatus === 'done' ? fact.topicsUpdatedAt : fact.createdAt) ?? '') || 0,
          unscored: stats.waiting > 0,
        }),
      );
      // Without an AI service nothing makes topics, so a fact with none is not waiting for any.
      const none = !deps.hasAi() && !waiting && !hadStory && !hasTopics;
      if (none) step = 'noTopics';
      // Nothing reads a fact's topics either, so there is no fetch to wait for.
      else if (!deps.hasAi() && step === 'fetching') step = null;
      const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
      return {
        id: fact.id,
        title: sentenceCase(primary(fact.statement)),
        statement: sentenceCase(fact.statement),
        topics,
        stats: hadStory
          ? { high: stats.high, medium: stats.medium, low: stats.low, unread: stats.unread, waiting: stats.waiting, newestAt: iso(stats.newestMs), lastNewAt: iso(stats.lastNewMs) }
          : null,
        step,
        work:
          none || !work.state || (work.state === 'fetching' && !work.moving)
            ? null
            : { kind: work.state === 'waiting' ? 'reading' : work.state, share: work.bar === 'share' ? work.share : null },
        startsAt: waiting ? expiry().factStartsAt(fact) : null,
        endsAt: expiry().factEndsAt(fact),
        level: factService().factFeedLevel(fact.metadata),
        home: home(fact),
      };
    };
    return { facts, rows, card };
  }

  async function factOf(id: string): Promise<Fact> {
    const fact = (await factService().getFacts()).find((f) => f.id === id);
    if (!fact) throw unknownFact();
    return fact;
  }

  const topicsOf = async (id: string) => (await topicService().getByFact(id)).filter((t) => t.pendingDeleteAt == null);

  /** "Show less of": the fact's turned down topics, then its negative and suppressed ones, each text once. */
  async function showLess(factId: string): Promise<{ id: string; text: string; remove(): Promise<unknown> }[]> {
    const rows = await firstValueFrom(declines().listDeclinedTopics());
    const { normalizeTopicText, createTopics, retire, reactivate } = topicService();
    const { DEFAULT_HARNESS_CONFIG } = client<{ DEFAULT_HARNESS_CONFIG: { topicGen: { llmTopicWeight: number } } }>('news-harness/core/config');
    const chips = [
      ...rows
        .filter((r) => r.sourceFactId === factId)
        .map((d) => ({
          id: `d:${d.id}`,
          text: d.text,
          remove: async () => {
            await declines().removeDecline(d.id);
            // A phrase typed here also wrote a filter: lift that. A topic turned down wrote none: bring it back.
            const filters = (await suppressions().getActive()).filter((s) => normalizeTopicText(s.pattern) === normalizeTopicText(d.text));
            if (filters.length) for (const f of filters) await suppressions().retireSuppression(f.id);
            else await createTopics([{ factId, text: d.text, weight: DEFAULT_HARNESS_CONFIG.topicGen.llmTopicWeight }]);
          },
        })),
      ...(await topicsOf(factId))
        .filter((t) => t.status === 'suppressed' || (t.status === 'active' && t.weight < 0))
        // A negative topic pulls stories down: retire it. A suppressed one was a real interest.
        .map((t) => ({ id: `t:${t.id}`, text: t.text, remove: () => (t.weight < 0 ? retire(t.id) : reactivate(t.id)) })),
    ];
    const said = new Set<string>();
    return chips.filter((c) => {
      const key = normalizeTopicText(c.text);
      return !said.has(key) && !!said.add(key);
    });
  }

  async function page(id: string, sort: 'priority' | 'newest'): Promise<FactPage> {
    const c = await viewContext(deps.hasAi());
    const [{ facts, rows, card }, statements] = await Promise.all([read(c.reader), factStatements()]);
    const at = facts.findIndex((f) => f.id === id);
    if (at < 0) throw unknownFact();
    const fact = facts[at];
    const row = rows.get(id);
    const groups = shownStories(row?.groups ?? [], c.reader, sort);
    const discarded = shownStories(row?.discarded ?? [], c.reader, 'newest');
    const stories = storiesPerTopic(groups);
    const topics = (await topicsOf(id)).filter((t) => t.status === 'active' && t.weight >= 0);
    const stored = places().factPlaces(fact);
    const { PLACE_GLOBAL } = places();
    const endsAt = expiry().factEndsAt(fact);
    const { firstDay } = rules().eventWindow(fact.statement, { endsAt, travel: rules().isTravelAttribute(fact.questionnaireAttribute) }, Date.now());
    const next = facts.slice(at + 1).find((f) => rows.get(f.id)?.groups.length);
    return {
      card: card(fact),
      articles: groups.map((g) => pickOf(g.data, c, statements)),
      addedAt: Object.fromEntries(groups.map((g) => [g.data.articleId, new Date(g.addedMs).toISOString()])),
      discarded: discarded.map((g) => pickOf(g.data, c, statements)),
      topics: topics.map((t) => ({ id: t.id, text: sentenceCase(t.text), stories: stories(t).length })),
      showLess: (await showLess(id)).map(({ id: chip, text }) => ({ id: chip, text })),
      topicsAuto: factService().isFactTopicsAuto(fact),
      canSuggest: deps.hasAi(),
      // The client's TOPICS_ASK_REMOVAL.
      askRemoval: topics.length === 0 && (fact.topicsStatus ?? 'done') === 'done' && fact.metadata?.topics_ask_removal === true,
      places: stored.filter((p) => p !== PLACE_GLOBAL).map(placeOf),
      anywhere: stored.includes(PLACE_GLOBAL),
      weekBefore: firstDay ? rules().weekBefore(firstDay, Date.now()) : null,
      next: next ? { id: next.id, statement: sentenceCase(next.statement) } : null,
    };
  }

  async function apply(fact: Fact, change: FactEdit): Promise<void> {
    const id = fact.id;
    if ('topicsAuto' in change) return factService().setFactTopicsAuto(id, change.topicsAuto);
    if ('addTopic' in change) {
      const [text] = cleanTopicTexts([change.addTopic]);
      const { DEFAULT_HARNESS_CONFIG } = client<{ DEFAULT_HARNESS_CONFIG: { topicGen: { llmTopicWeight: number } } }>('news-harness/core/config');
      // The weight matters: a topic at 0 is never asked for.
      await topicService().createTopics([{ factId: id, text, weight: DEFAULT_HARNESS_CONFIG.topicGen.llmTopicWeight }]);
    } else if ('showLess' in change) {
      const [text] = cleanTopicTexts([change.showLess]);
      await declines().recordDecline(text, id);
      // A typed phrase is a soft filter that never expires.
      await suppressions().addSuppression({ pattern: text, keywords: [text], strength: 0.5, source: 'user', expiresAt: null });
    } else if ('undoShowLess' in change) {
      // Gone already: a second click.
      await (await showLess(id)).find((c) => c.id === change.undoShowLess)?.remove();
    } else if ('level' in change) await factService().setFactFeedLevel(id, change.level);
    else if ('startsAt' in change) await expiry().setFactStartsAt(id, change.startsAt);
    else if ('endsAt' in change) await expiry().setFactEndsAt(id, change.endsAt);
    else {
      const stored = places().factPlaces(fact);
      const { PLACE_GLOBAL } = places();
      let next: string[];
      if ('addPlace' in change) {
        const alpha2 = alpha2Of(change.addPlace);
        if (!alpha2) throw new PodError('bad_input', 'That is not a country code.', 'pass an alpha-3 code');
        next = [...stored.filter((p) => p !== PLACE_GLOBAL), alpha2];
      } else if ('removePlace' in change) next = stored.filter((p) => placeOf(p).id !== change.removePlace);
      else next = [PLACE_GLOBAL];
      await factService().setFactPlaces(id, next, 'user');
    }
  }

  return {
    facts: {
      async cards() {
        const { facts, card } = await read(await readReader());
        return { facts: facts.map(card) };
      },
      page,
      async topicArticles(id, topicId) {
        const c = await viewContext(deps.hasAi());
        const [{ rows }, statements] = await Promise.all([read(c.reader), factStatements()]);
        await factOf(id);
        const topic = (await topicsOf(id)).find((t) => t.id === topicId);
        if (!topic) throw new PodError('unknown_topic', 'That topic is no longer saved.', 'call facts.page for the topics');
        const stories = storiesPerTopic(shownStories(rows.get(id)?.groups ?? [], c.reader, 'priority'));
        return { topic: sentenceCase(topic.text), articles: stories(topic).map((g) => pickOf(g.data, c, statements)) };
      },
      // A place is added to those the fact has, so two edits of one fact must not read the same ones.
      edit: (id, change) =>
        serial(`fact:${id}`, async () => {
          const fact = await factOf(id);
          if ('startsAt' in change || 'endsAt' in change) checkDays(change);
          try {
            await apply(fact, change);
          } catch (e) {
            if (e instanceof PodError) throw e;
            throw new PodError('write_failed', 'The change could not be saved.', 'try again; if it keeps failing, restart the pod');
          }
          return page(id, 'priority');
        }),
    },
    clear() {
      furthest.clear();
    },
    stop: unsubscribe,
  };
}

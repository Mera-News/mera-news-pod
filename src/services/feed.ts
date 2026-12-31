// The Feed as the Mera News app orders it. The order code is the client's; this file holds what the
// app's Feed screen holds for one reading session, so nothing moves under the reader. No headline is
// ever logged.
import { randomUUID } from 'node:crypto';
import type { FeedPage, FeedRow, FeedSort, PodServices, Progress } from '../plugin-api';
import type { AreaDeps } from './area';
import { factStatements, pickOf, viewContext, type ReaderContext, type SuggestionRow } from './article-view';
import { markSkipped, readCardStates } from './card-state';
import { client } from './client';
import { displayedSuggestionOf, newFeedRowSession, resolveFeedRowDisplay, type FeedRowSession } from './ported/feed-row-display';
import { countWithheldArrivals, ingest, withLiveMutes, type FeedItem, type FeedOrder } from './ported/feed-order';
import { compareStories } from './ported/story-order';
import { serial } from './serial';

type Row = SuggestionRow & { storyKey?: string | null; scoredAt?: number | null; createdAt: string };
type CardStates = Record<string, { keys?: string[]; at: number }>;
type Pin = { ids: string[]; closed: boolean };

interface Session extends FeedOrder {
  id: string;
  used: number;
  sort: FeedSort;
  autoInsert: boolean;
  /** Read once: a mark made now changes the order only in the next session. */
  cardStates: CardStates;
  opened: ReadonlySet<string>;
  reader: ReaderContext | null;
  startedAt: number;
  newSince: number;
  pin: Pin;
  tail: unknown;
  display: FeedRowSession;
  /** The last reply's cards, by row key, and row keys by the article each showed. */
  sent: string[];
  keyOf: Map<string, string>;
  above: { id: string }[];
  renderedAfterPicks: number;
  shown: Set<string>;
  /** The top picks the session started with; null until it has any row. */
  startTop: Set<string> | null;
  dividerShown: boolean;
}

const MAX_SESSIONS = 8;
const IDLE_MS = 30 * 60_000;
const COUNT_KEPT_MS = 10 * 60_000;
const DAY_MS = 24 * 3_600_000;
const QUIET = new Set(['idle', 'done', 'failed', 'paused-offline']);

const entries = () =>
  client<{
    EMPTY_PIN: Pin;
    arrivalFloor(sent: string[], onScreen: ReadonlySet<string>): number;
    extendPin(pin: Pin, sorted: { id: string }[], deepest: string | null, floor: number, renderedAfterPicks: number): Pin;
    layoutFeed(input: object): { rows: FeedItem[]; picks: number; above: FeedItem[]; heldCount: number; renderedAfterPicks: number };
    isNewCard(arrivedAt: number, seen: boolean, since: number): boolean;
    arrivedAtOf(row: SuggestionRow): number;
    deriveLastLeftAt(states: CardStates, now: number): number;
    isLowStory(row: SuggestionRow): boolean;
  }>('feed-ordering/feed-entries');
const visibility = () => client<{ isNotRead(row: SuggestionRow): boolean; isDiscardedVisible(row: SuggestionRow, cutoffMs: number): boolean }>('feed-ordering/pending-visibility');
const tailCode = () =>
  client<{
    newNotReadTailSession(): unknown;
    foldNotReadTail(session: unknown, all: FeedItem[], cap: undefined, mayShow: () => boolean): { tail: FeedItem[]; withheld: Set<string>; notReadArticles: number };
    showsNotReadDivider(tail: FeedItem[], shown: (item: FeedItem) => SuggestionRow): boolean;
  }>('feed-ordering/not-read-tail');
const muted = (name: string | null, reader: ReaderContext | null) =>
  client<{ isMutedPublication(name: string | null, reader: ReaderContext | null): boolean }>('feed-ordering/publication-tags').isMutedPublication(name, reader);
const suggestions = () => client<{ loadSuggestions(): Promise<Row[]> }>('database/services/article-suggestion-reads').loadSuggestions();

/** The rows the Feed may show: none the person's AI app turned down. */
async function rowsFor(deps: AreaDeps): Promise<Row[]> {
  const leftOut = deps.leftOut();
  return (await suggestions()).filter((r) => !leftOut.has(r.articleId));
}

/** Rows of the last day Mera has read, those that passed, and those of them opened. */
function dayCounts(rows: Row[], opened: ReadonlySet<string>, reader: ReaderContext | null) {
  const { relevancePassesGate } = client<{ relevancePassesGate(row: Row): boolean }>('stores/fact-rows-selector');
  const since = Date.now() - DAY_MS;
  const analysed = rows.filter((r) => r.status !== 'unscored' && Date.parse(r.firstPubDate) >= since);
  const relevant = analysed.filter((r) => relevancePassesGate(r) && !muted(r.publication_name, reader));
  return { analysed: analysed.length, relevant: relevant.length, read: relevant.filter((r) => opened.has(r.articleId)).length };
}

export function createFeed(deps: AreaDeps): { feed: PodServices['feed']; clear?(): void; stop?(): void } {
  const sessions = new Map<string, Session>();
  let published: { count: number; at: number } | null = null;

  // What a running read is doing. The stage never goes back within one run.
  const forYou = () => client<{ useForYouStore: { getState(): any; subscribe(fn: () => void): () => void } }>('stores/for-you-store').useForYouStore;
  const scheduler = () => client<{ useSchedulerStore: { getState(): any; subscribe(fn: () => void): () => void } }>('scheduler/scheduler-store').useSchedulerStore;
  let previousStage: Progress['stage'] | null = null;
  let finishedAt: unknown;
  const progress = (): Progress | null => {
    const s = forYou().getState();
    if (finishedAt !== s.lastProcessingRunFinishedAt) {
      finishedAt = s.lastProcessingRunFinishedAt;
      previousStage = null;
    }
    const schedulerRunning = scheduler().getState().taskCurrentStatus['feed-sync'] === 'running';
    const syncState: string | null = s.syncStatusMessage?.state ?? null;
    const isFeedProcessing = s.isDeviceProcessing || s.asyncJobPhase !== 'idle' || (syncState !== null && !QUIET.has(syncState));
    if (!schedulerRunning && !isFeedProcessing) return (previousStage = null);
    const stages = client<{ resolveProcessingStage(input: object): Progress['stage'] | null; processingStageIndex(stage: string): number }>('services/processing-stage');
    const stage = stages.resolveProcessingStage({
      syncState,
      schedulerRunning,
      isFeedProcessing,
      asyncJobPhase: s.asyncJobPhase,
      isDeviceProcessing: s.isDeviceProcessing,
      chunks: s.chunkStates?.chunks ?? null,
      previousStage,
    });
    if (!stage) return null;
    previousStage = stage;
    const rating = stage === 'analysing' || stage === 'summarising';
    const [done, total] =
      stage === 'downloading'
        ? [s.hydrationCompleted, s.hydrationTotal]
        : stage === 'grouping'
          ? [s.chunkStates?.ready, s.chunkStates?.total]
          : rating
            ? s.batchProgress?.total > 0
              ? [s.batchProgress.done, s.batchProgress.total]
              : [s.asyncJobProcessedCount, s.asyncJobTotalCount]
            : [0, 0];
    return { stage, index: stages.processingStageIndex(stage), done: done ?? 0, total: total ?? 0 };
  };
  // A run starts with no table written, so no change event would tell an open page.
  let told: Progress['stage'] | null = null;
  const watch = () => {
    const stage = progress()?.stage ?? null;
    if (stage === told) return;
    told = stage;
    deps.poke();
  };
  const unwatch = [forYou().subscribe(watch), scheduler().subscribe(watch)];

  const problems = async () => {
    const status = await deps.problems();
    const has = (code: string) => status.problems.some((p) => p.code === code);
    const news = has('data_key_refused')
      ? 'The news server refused your key.'
      : has('read_failing')
        ? "Can't reach the news right now."
        : null;
    return {
      news,
      ai: deps.hasAi() && has('ai_key_refused') ? 'Your AI service refused the key.' : null,
      lastRunAt: status.lastRunAt,
    };
  };

  /** `newSince`: one reading visit keeps its own, however often its order starts over. */
  async function start(sort: FeedSort, autoInsert: boolean, newSince?: number): Promise<Session> {
    const now = Date.now();
    const [cardStates, c] = await Promise.all([readCardStates(), viewContext(deps.hasAi())]);
    const s: Session = {
      id: randomUUID(),
      used: now,
      sort,
      autoInsert,
      cardStates,
      opened: c.opened,
      reader: c.reader,
      startedAt: now,
      newSince: newSince ?? entries().deriveLastLeftAt(cardStates, now),
      order: [],
      itemsById: new Map(),
      pin: entries().EMPTY_PIN,
      tail: tailCode().newNotReadTailSession(),
      display: newFeedRowSession(),
      sent: [],
      keyOf: new Map(),
      above: [],
      renderedAfterPicks: 0,
      shown: new Set(),
      startTop: null,
      dividerShown: false,
    };
    sessions.set(s.id, s);
    // A Map keeps insertion order and every use moves a session to the end, so the first is the oldest.
    for (const id of sessions.keys()) {
      if (sessions.size <= MAX_SESSIONS) break;
      sessions.delete(id);
    }
    return s;
  }

  async function page(s: Session, q: { deepest: string | null; onScreen: string[]; limit: number }, reset: boolean): Promise<FeedPage> {
    // The marks as they are now say what was seen; the order goes by those the session began with.
    const [rows, c, facts, problem, marks] = await Promise.all([rowsFor(deps), viewContext(deps.hasAi()), factStatements(), problems(), readCardStates()]);
    const reader = withLiveMutes(s.reader, c.reader);
    const { isNotRead, isDiscardedVisible } = visibility();
    const keyOf = (id: string) => s.keyOf.get(id) ?? id;

    // The pin grows from what was shown, before anything new joins: an arrival lands past the screen.
    const onScreen = new Set(q.onScreen.map(keyOf));
    for (const id of onScreen) s.shown.add(id);
    if (s.sent.length) {
      s.pin = entries().extendPin(s.pin, s.above, q.deepest && keyOf(q.deepest), entries().arrivalFloor(s.sent, onScreen), s.renderedAfterPicks);
    }

    const { buildReadSnapshot } = client<{ buildReadSnapshot(states: CardStates, opened: ReadonlySet<string>, rows: Row[]): unknown }>('feed-ordering/read-snapshot');
    const { buildFeedList } = client<{ buildFeedList(rows: Row[], excluded: Set<string>, now: number, reader: ReaderContext | null, opts: object): FeedItem[] }>('stores/feed-list-selector');
    const all = buildFeedList(rows, new Set(), Date.now(), reader, { includeReasonPending: true, includeUnscored: true, read: buildReadSnapshot(s.cardStates, s.opened, rows) });
    // Every fetched story Mera has not read, as the app lists them, not only those it failed on.
    const folded = tailCode().foldNotReadTail(s.tail, all, undefined, () => true);

    const byId = new Map<string, SuggestionRow>(rows.map((r) => [r._id, r]));
    const byArticle = new Map(rows.map((r) => [r.articleId, r]));
    // A row whose every article is gone (deleted, or turned down) leaves the order.
    const alive = (item: FeedItem) => item.memberIds.some((id) => byArticle.has(id));
    // A session's first order keeps what was opened, so it sinks as in the app; only a later arrival of it is left out.
    ingest(s, all.filter((it) => !isNotRead(it.suggestion) && !folded.withheld.has(it.id)), s.order.length ? c.opened : new Set<string>());
    s.order = s.order.filter((id) => {
      if (alive(s.itemsById.get(id)!)) return true;
      s.itemsById.delete(id);
      return false;
    });
    // A frozen lead article that is gone gives way to the story's own.
    for (const [id, frozen] of s.display.frozenRep) if (!byArticle.has(frozen.articleId)) s.display.frozenRep.delete(id);
    const shown = (item: FeedItem) => displayedSuggestionOf(item, byId, s.display);

    // A story Mera read and discarded, or folded behind another card, leaves the not-read rows.
    const attached = new Set(all.flatMap((it) => it.memberIds.slice(it.memberIds.length - (it.attachedCount ?? 0))));
    const departs = (item: FeedItem) => item.memberIds.every((id) => attached.has(id) || (byArticle.has(id) && isDiscardedVisible(byArticle.get(id)!, -Infinity)));
    const tail = folded.tail.filter((it) => alive(it) && !muted(it.suggestion.publication_name, reader) && !(isNotRead(it.suggestion) && departs(it)));

    // A story in the not-read rows is not also shown above them.
    const inTail = new Set(tail.flatMap((it) => it.memberIds));
    const data = s.order.map((id) => s.itemsById.get(id)!).filter((it) => !muted(shown(it).publication_name, reader) && !it.memberIds.some((id) => inTail.has(id)));
    const layout = entries().layoutFeed({ data, cardStates: s.cardStates, openedArticleIds: s.opened, nowMs: s.startedAt, shown, ctx: reader, pin: s.pin, tail, show: 'all' });
    let above = layout.above;
    if (s.sort !== 'picked') {
      // The pinned rows come first from the layout and keep their places.
      const pinned = new Set(s.pin.ids);
      const compare = compareStories(s.sort);
      const story = (item: FeedItem) => {
        const row = shown(item) as Row;
        return { id: item.id, relevance: row.relevance ?? 0, pubDateMs: Date.parse(row.firstPubDate) || Date.parse(row.createdAt) || 0, unread: isNotRead(row) };
      };
      above = [...above.filter((it) => pinned.has(it.id)), ...above.filter((it) => !pinned.has(it.id)).sort((a, b) => compare(story(a), story(b)))];
    }
    const picks = above.length;
    const items = [...above, ...layout.rows.slice(layout.picks)];
    const run = progress();
    // shortcut: the app also waits for a run that finished after the session began before it closes the pin; do that if arrivals are seen to be cut off early.
    if (!s.autoInsert && !s.pin.closed && run === null && picks > 0) s.pin = { ids: above.map((it) => it.id), closed: true };

    const { isLowStory, isNewCard, arrivedAtOf } = entries();
    if (s.startTop === null && s.order.length) s.startTop = new Set(s.order.filter((id) => !isLowStory(s.itemsById.get(id)!.suggestion)));

    const seen = (item: FeedItem) => !!marks[item.id] || c.opened.has(item.suggestion.articleId);
    const isTop = (item: FeedItem) => !isNotRead(shown(item)) && !isLowStory(shown(item));
    // High and Medium picks that landed below a Low one the person has not read. Only in Mera's own order.
    const unread = items.filter((it) => !seen(it));
    const firstBelow = s.sort === 'picked' ? unread.findIndex((it) => !isTop(it)) : -1;
    const newAbove = firstBelow < 0 ? 0 : unread.slice(firstBelow).filter((it) => isTop(it) && !s.startTop?.has(it.id) && !s.shown.has(it.id)).length;

    const arriving = new Set(all.filter((it) => folded.withheld.has(it.id) && !it.memberIds.some((id) => inTail.has(id))).map((it) => it.id));
    const held = layout.heldCount + countWithheldArrivals(all.filter((it) => !isNotRead(it.suggestion)), arriving, s, c.opened) + newAbove;

    if (!s.dividerShown && picks > 0 && tailCode().showsNotReadDivider(tail, shown)) s.dividerShown = true;

    const out: FeedRow[] = [];
    const sent: string[] = [];
    s.keyOf.clear();
    for (const [index, item] of items.entries()) {
      if (index === picks && picks > 0 && s.dividerShown && out.length < q.limit) out.push({ kind: 'divider', count: folded.notReadArticles });
      if (sent.length === q.limit) break;
      const display = resolveFeedRowDisplay(item, byId, s.display);
      sent.push(item.id);
      s.keyOf.set(display.suggestion.articleId, item.id);
      out.push({
        kind: 'card',
        key: item.id,
        compact: display.compact && index < picks,
        isNew: isNewCard(arrivedAtOf(item.suggestion), seen(item), s.newSince),
        seen: seen(item),
        reserveNote: display.reserveNoteSpace,
        moreReports: display.similar?.count ?? null,
        article: pickOf(display.suggestion, c, facts),
      });
    }
    s.sent = sent;
    s.above = above.map((it) => ({ id: it.id }));
    s.renderedAfterPicks = layout.renderedAfterPicks;

    const line = run && !items.length ? 'updating' : problem.news ? 'news' : problem.ai ? 'ai' : 'count';
    return { state: 'ready', session: s.id, reset, rows: out, total: items.length, picks, held, newAbove, progress: run, bar: { line, count: dayCounts(rows, c.opened, reader).relevant } };
  }

  return {
    feed: {
      async open(q) {
        const facts = await factStatements();
        if (!facts.size) {
          return { state: 'noProfile', session: '', reset: false, rows: [], total: 0, picks: 0, held: 0, newAbove: 0, progress: null, bar: { line: 'count', count: 0 } };
        }
        const settings = client<{ getSetting(key: string): Promise<string | null> }>('database/services/setting-service');
        const { autoInsert } = client<{ parseFeedAlgo(raw: string | null): { autoInsert: boolean } }>('feed-ordering/feed-algo').parseFeedAlgo(await settings.getSetting('feed_algo'));
        const now = Date.now();
        for (const [id, s] of sessions) if (now - s.used > IDLE_MS) sessions.delete(id);
        let s = q.session ? sessions.get(q.session) : undefined;
        const newSince = s?.newSince;
        if (s && (q.reset || s.sort !== q.sort || s.autoInsert !== autoInsert)) {
          sessions.delete(s.id);
          s = undefined;
        }
        const reset = !s;
        if (s) {
          s.used = now;
          sessions.delete(s.id);
          sessions.set(s.id, s);
        } else s = await start(q.sort, autoInsert, newSince);
        const session = s;
        // Two calls of one page must not fold the same arrivals at once.
        return serial(`feed:${session.id}`, () => page(session, q, reset));
      },

      async seen(ids) {
        const byArticle = new Map((await suggestions()).map((r) => [r.articleId, r]));
        await markSkipped(
          ids.map((id) => {
            const row = byArticle.get(id);
            return { id, stableClusterId: row?.clusters?.find((x) => x.stableClusterId)?.stableClusterId ?? null, storyKey: row?.storyKey ?? null };
          }),
        );
        return { ok: true };
      },

      async counts() {
        const [rows, c, problem] = await Promise.all([rowsFor(deps), viewContext(deps.hasAi()), problems()]);
        if (!published || Date.now() - published.at > COUNT_KEPT_MS) {
          const reply = await deps.services.news.graphql({ query: 'query GetRecentArticleCount { recentArticleCount }', operationName: 'GetRecentArticleCount' });
          const count = (reply as { data?: { recentArticleCount?: unknown } }).data?.recentArticleCount;
          published = typeof count === 'number' ? { count, at: Date.now() } : null;
        }
        return {
          published: published?.count ?? null,
          ...dayCounts(rows, c.opened, c.reader),
          lastRunAt: problem.lastRunAt,
          problem: problem.news ? { message: problem.news, page: 'server' } : problem.ai ? { message: problem.ai, page: 'ai' } : null,
        };
      },

      async refresh() {
        // `readNow` answers once the whole read is done, and at once when none starts.
        const read = deps.readNow();
        read.catch(() => {});
        const answer = await Promise.race([read, new Promise<string>((resolve) => setImmediate(() => resolve('ran')))]);
        return { started: answer === 'ran' };
      },
    },
    clear() {
      sessions.clear();
      published = null;
    },
    stop() {
      for (const off of unwatch) off();
      sessions.clear();
    },
  };
}

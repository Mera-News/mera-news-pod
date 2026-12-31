// The services plugins use: the profile, the suggestions, and reading control. Everything here runs
// once the client is up. Client modules are loaded inside functions, never at the top of a file,
// because the client may not be loaded before the pod registers its host.
import type { ServicesContext } from '../boot';
import { createNotifier, NOTIFY_LEVELS, PartialSendError } from '../notify';
import type { PickView, PodServices } from '../plugin-api';
import { createDisplayService } from './display';
import { createEvents } from './events';
import { createFollowed } from './followed';
import { createAiService, reasonsOn } from './ai-service';
import { createCommands } from './commands';
import { createLedger, PodError } from './ledger';
import { readFeed } from './picks';
import { createModelService } from './model';
import { createChat } from './chat';
import { createNewsService } from './news';
import { createNewsSource } from './news-source';
import { createOnboarding } from './onboarding';
import { createProfile, readSetup } from './profile';
import { createStories } from './stories';
import { buildStatus, fetchLimits, judge, lastRunAtOf, problemsOf, takeSnapshot, UNKNOWN_SERVER, type DataServerInfo } from './status';
import { watchFinishedStories, watchTopicsReady } from './watchers';
import { createActivity } from './activity';
import { createArticle } from './article';
import { createChanges } from './changes';
import { createExplore } from './explore';
import { createFacts } from './facts';
import { createFeed } from './feed';
import { createFeedback } from './feedback';
import { createInbox } from './inbox';
import { createLibrary } from './library';
import { createNav } from './nav';
import { createPublications } from './publications';
import { createSettings } from './settings';
import { createSetup } from './setup';
import type { AreaDeps } from './area';
import { client } from './client';
import { dropAllUndo, undo } from './undo';

export { PodError } from './ledger';

/** How long a status waits, once after a start, to learn what the news server offers. */
const FIRST_ANSWER_MS = 2000;

/** `meraNewsBase` replaces https://api.mera.news, for tests only. */
export function createServices(context: ServicesContext & { meraNewsBase?: string }): { services: PodServices; stop(): void } {
  const { cfg, control, log } = context;
  // noAi is read at every snapshot: an AI service can be set while the pod runs.
  const snapshotInputs = {
    keyRefused: context.keyRefused,
    get noAi() {
      return !cfg.ai;
    },
    picksSetAside: undefined as string | undefined,
  };
  const baseLedger = createLedger(cfg.paths.picksFile);
  snapshotInputs.picksSetAside = baseLedger.setAside;
  const changes = createEvents((line) => log('warning', line));
  // Numbering a new story changes the pick history without touching a table, so it is reported here.
  const ledger: typeof baseLedger = {
    ...baseLedger,
    async run(fn) {
      const before = baseLedger.position();
      const out = await baseLedger.run(fn);
      const after = baseLedger.position();
      if (before.epoch !== after.epoch || before.head !== after.head) changes.poke();
      return out;
    },
  };
  // One abort ends a paced ntfy burst and every send in flight when the pod stops.
  const stopping = new AbortController();
  const targets = createNotifier(cfg, undefined, stopping.signal);
  const running = targets.length > 0;
  // Asked once, in the background: a plugin that needs it waits for the answer.
  const dataServer = fetchLimits(cfg);
  let known: DataServerInfo | undefined;
  // A status asked while a server that does not answer is still being tried must not wait for it.
  let giveUp: NodeJS.Timeout | undefined;
  const soon = Promise.race([dataServer, new Promise<DataServerInfo>((resolve) => (giveUp = setTimeout(resolve, FIRST_ANSWER_MS, UNKNOWN_SERVER)))]);
  void dataServer.then((info) => {
    known = info;
    clearTimeout(giveUp);
  });
  const profile = createProfile(() => dataServer, () => !!cfg.ai);
  const news = createNewsService(cfg);
  // Before the first read of the Feed: a story the assistant left out is never a pick.
  const stories = createStories({ news, profile, file: cfg.paths.verdictsFile, onChange: changes.poke });
  const chat = createChat({ hasAi: () => !!cfg.ai, news });

  /** Reads the Feed and numbers its new stories, inside the ledger's one chain. */
  const feed = () =>
    ledger.run(async (tx) => {
      const { candidates, liveIds } = await readFeed(stories.leftOut());
      const seqs = tx.register(candidates.map((c) => c.memberIds), liveIds);
      return candidates.map((c, i) => ({ seq: seqs[i], pick: c.pick }));
    });

  // Sends new picks at the top levels, each target on its own chain and its own position, so a failing
  // or slow target never holds another back. At least once per target: a position moves only after its
  // send worked, so a failure or a crash in between sends it again. The saved position is the slowest
  // target's, so a restart may repeat picks to a faster target, never lose them.
  // shortcut: a failed send is retried when the next story finishes, not on a timer, so a long quiet gap delays it; upgrade to a timer if that matters.
  // A notifier starts at the newest pick when it is first turned on, or when the history starts
  // over, so it never sends the backlog of stories found before it was on.
  const positions = new Map<string, number>();
  const chains = new Map<string, Promise<void>>();
  const arm = async () => {
    if (!running) {
      if (control.get().notifyEpoch !== null) control.setNotifyPosition(null, 0);
      return;
    }
    await feed();
    const { epoch, head } = ledger.position();
    if (control.get().notifyEpoch !== epoch) control.setNotifyPosition(epoch, head);
  };
  const saveSlowest = () => {
    if (stopping.signal.aborted) return;
    control.setNotifiedSeq(Math.min(...targets.map((t) => positions.get(t.name) ?? control.get().notifiedSeq)));
  };
  let sending: Promise<void> = arm().catch((error) => log('warning', `The notifier could not start: ${(error as Error).message}`));
  const deliver = (target: (typeof targets)[number], picks: { seq: number; pick: PickView }[]) => {
    const run = async () => {
      if (stopping.signal.aborted) return;
      const from = positions.get(target.name) ?? control.get().notifiedSeq;
      const fresh = picks.filter((p) => p.seq > from).sort((a, b) => a.seq - b.seq);
      if (!fresh.length) return;
      const important = fresh.filter((p) => NOTIFY_LEVELS.includes(p.pick.level));
      try {
        if (important.length) await target.send(important.map((p) => p.pick));
        positions.set(target.name, fresh[fresh.length - 1].seq);
      } catch (error) {
        if (stopping.signal.aborted) return;
        // What was delivered stays delivered: the retry starts after the last pick that got through.
        if (error instanceof PartialSendError) positions.set(target.name, important[error.delivered - 1].seq);
        log('warning', `A notifier could not send and will try again: ${(error as Error).message}`);
      }
      saveSlowest();
    };
    chains.set(target.name, (chains.get(target.name) ?? Promise.resolve()).then(run));
  };
  const notifyNew = (picks: { seq: number; pick: PickView }[]) => {
    if (!running) return;
    sending = sending
      .then(() => {
        if (stopping.signal.aborted) return;
        const fresh = picks.filter((p) => p.seq > control.get().notifiedSeq).sort((a, b) => a.seq - b.seq);
        if (!fresh.length) return;
        if (!targets.length) control.setNotifiedSeq(fresh[fresh.length - 1].seq);
        for (const target of targets) deliver(target, picks);
      })
      .catch((error) => log('warning', `A notifier could not send and will try again: ${(error as Error).message}`));
  };

  const stopTopics = watchTopicsReady((line) => log('warning', line));
  const stopStories = watchFinishedStories(async () => notifyNew(await feed()), (line) => log('warning', line));

  // Served while reading is paused: it only reads what is already stored.
  const display = createDisplayService();
  const onboarding = createOnboarding(news);
  const deps: AreaDeps & { forgetPicks(): Promise<void> } = {
    paths: cfg.paths,
    fetch: context.aiFetch,
    log,
    // Set below: an area reads the others when it is called, never while it is made.
    get services() {
      return services;
    },
    hasAi: () => !!cfg.ai,
    leftOut: stories.leftOut,
    clearVerdicts: stories.clearVerdicts,
    forgetPicks: stories.forgetPicks,
    dropAll() {
      dropAllUndo();
      for (const area of each) area.clear?.();
    },
    poke: changes.poke,
    async problems() {
      const snapshot = await takeSnapshot(snapshotInputs);
      return { problems: problemsOf(snapshot), lastRunAt: lastRunAtOf(snapshot) };
    },
    readNow: () => services.reading.readNow(),
  };
  const areas = {
    feed: createFeed(deps),
    article: createArticle(deps),
    feedback: createFeedback(deps),
    facts: createFacts(deps),
    changes: createChanges(deps),
    explore: createExplore(deps),
    publications: createPublications(deps),
    library: createLibrary(deps),
    activity: createActivity(deps),
    inbox: createInbox(deps),
    nav: createNav(deps),
    setup: createSetup(deps),
    settings: createSettings(deps),
  };
  const each: { clear?(): void; stop?(): void }[] = Object.values(areas);
  const services: PodServices = {
    undo,
    feed: areas.feed.feed,
    article: areas.article.article,
    feedback: areas.feedback.feedback,
    facts: areas.facts.facts,
    changes: areas.changes.changes,
    explore: areas.explore.explore,
    publications: areas.publications.publications,
    library: areas.library.library,
    activity: areas.activity.activity,
    inbox: areas.inbox.inbox,
    nav: areas.nav.nav,
    setup: areas.setup.setup,
    settings: areas.settings.settings,
    onboarding: onboarding.onboarding,
    aiService: createAiService({
      paths: cfg.paths,
      fetch: context.aiFetch,
      apply: context.applyAi,
      keyFromEnv: context.aiKeyFromEnv,
      hasAi: () => !!cfg.ai,
      readNow: () => services.reading.readNow(),
      log,
    }),
    commands: createCommands(log, display),
    profile,
    // The person's own action, like model: served while reading is paused.
    chat: chat.chat,
    // Chat is the person's own action, so it is served while reading is paused.
    model: createModelService(cfg),
    news,
    newsSource: createNewsSource({ paths: cfg.paths, fetch: context.aiFetch, base: context.meraNewsBase, keyFromEnv: context.dataKeyFromEnv }),
    // Served while reading is paused, like the news: the assistant or the person asks for it.
    stories: stories.stories,
    followed: createFollowed({ hasAi: () => !!cfg.ai }),
    display,
    events: changes.events,

    suggestions: {
      async get({ since, limit, fits, peek }) {
        if (!Number.isInteger(limit) || limit < 1) throw new PodError('bad_limit', 'limit must be a whole number of at least 1.', 'pass a limit such as 10');
        const [snapshot, reply] = await Promise.all([
          takeSnapshot(snapshotInputs),
          ledger.run(async (tx) => {
            const { candidates, liveIds } = await readFeed(stories.leftOut());
            const seqs = tx.register(candidates.map((c) => c.memberIds), liveIds);
            const fitsPage = fits ? (page: { pick: PickView }[]) => fits(page.map((i) => i.pick)) : undefined;
            const taken = tx.take(candidates.map((c, i) => ({ seq: seqs[i], pick: c.pick })), since, limit, fitsPage, peek === true);
            return { ...taken, all: candidates.length };
          }),
        ]);
        const { state, hint, nextReadAt } = judge(snapshot, control.get().paused, reply.items.length);
        return {
          state,
          hint,
          nextReadAt,
          picks: reply.items.map((i) => i.pick),
          cursor: reply.cursor,
          more: reply.more,
          ...(reply.reset ? { reset: true } : {}),
        };
      },
    },

    reading: {
      // The scheduler's own answer: it is `paused` while reading is paused and `busy` while a read runs.
      async readNow() {
        return (require('mera-news-client/dist/lib/scheduler/AppScheduler') as { AppScheduler: { trigger(name: string): Promise<string> } }).AppScheduler.trigger('feed-sync');
      },
      async status() {
        // The website asks this after every change, so it only reads: no pick is numbered here.
        const [snapshot, { candidates }, server, setup] = await Promise.all([takeSnapshot(snapshotInputs), readFeed(stories.leftOut()), known ?? soon, readSetup(!!cfg.ai)]);
        return { ...buildStatus(cfg, control, { ...snapshot, reasons: reasonsOn() }, candidates.length, server), ...(setup.complete ? {} : { setup }) };
      },
      async set(change) {
        if (change.paused !== undefined) control.setPaused(change.paused);
        if (change.everyMinutes !== undefined) control.setEvery(change.everyMinutes);
        return services.reading.status();
      },
    },
  };

  return {
    services,
    stop() {
      stopping.abort();
      clearTimeout(giveUp);
      changes.stop();
      stopTopics();
      stopStories();
      onboarding.stop();
      chat.stop();
      for (const area of each) area.stop?.();
      dropAllUndo();
      // A paired phone's mute and topic delete leave timers in the client; a stopped pod keeps none.
      client<{ cancelPendingPurges(): void }>('database/services/publication-pref-ui-actions').cancelPendingPurges();
      client<{ cancelPendingDeletes(): void }>('database/services/topic-decline-service').cancelPendingDeletes();
    },
  };
}

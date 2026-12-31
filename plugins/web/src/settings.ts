// What the settings pages and the first run read and write: how the pod is, where the person is in
// setup, their preferences, the notifiers, their data and reading. A notifier address arrives in a POST
// body and is never returned or logged.
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { NotifyChange, PodServices, PodStatus, Prefs } from 'mera-news-pod/plugin-api';
import { AGENT_MARK, appHome, askLauncher, readLauncherState } from './app-home';
import { bad, boolOf, cursorOf, oneOf, textOf } from './args';
import type { createFirstRun } from './first-run';

type Routes<A> = Record<string, (a: A) => Promise<unknown>>;

const SETUP_STEPS = ['live', 'trust', 'follow', 'facts', 'feed', 'ending'] as const;

/** One notifier's part of the body, checked for shape; the pod checks the address. */
function notifier(value: unknown): { on: boolean; url?: string } {
  const v = value as { on?: unknown; url?: unknown } | null;
  const on = boolOf(v?.on, 'Say whether notifications are on or off.');
  return v!.url === undefined ? { on } : { on, url: textOf(v!.url, 1, 500, 'An address') };
}

export function createSettings(services: PodServices, deps: { dataDir: string; firstRun: ReturnType<typeof createFirstRun> }) {
  /** An AI app is connected, also while there is an AI service. */
  const agent = () => existsSync(path.join(deps.dataDir, AGENT_MARK));
  const statusReply = async (status: PodStatus) => {
    const connected = agent();
    const setup = await services.setup.state({ agent: connected });
    const { step } = deps.firstRun.read(status);
    // Setup can end elsewhere (another tab, an install that already has facts), so the saved step gives way.
    return { ...status, agent: connected, version: version(), firstRun: { step: step === 'setup' && setup.done ? 'done' : step, setup: { done: setup.done, step: setup.step } } };
  };

  const reads: Routes<URLSearchParams> = {
    '/api/status/': async () => statusReply(await services.reading.status()),
    '/api/setup/': async () => services.setup.state({ agent: agent() }),
    '/api/prefs/': async () => services.settings.prefs({ agent: agent() }),
    '/api/notify/': async () => services.settings.notify(),
    '/api/data/': async () => services.settings.data(),
    '/api/data/table/': async (q) => services.settings.table(textOf(q.get('key'), 1, 60, 'A table'), cursorOf(q.get('after'))),
  };
  const writes: Routes<Record<string, unknown>> = {
    '/api/setup/go/': async (body) => services.setup.go(oneOf(body.step, SETUP_STEPS, 'step'), { agent: agent() }),
    '/api/setup/finish/': async () => services.setup.finish({ agent: agent() }),
    async '/api/prefs/'(body) {
      const change: Partial<Prefs> = {};
      if (body.startupTab !== undefined) change.startupTab = oneOf(body.startupTab, ['feed', 'stories', 'explore', 'library'], 'tab');
      if (body.autoInsert !== undefined) change.autoInsert = boolOf(body.autoInsert, 'Say whether new stories join the Feed.');
      if (body.minimap !== undefined) change.minimap = boolOf(body.minimap, 'Say whether the Feed minimap shows.');
      if (body.relatedSort !== undefined) change.relatedSort = oneOf(body.relatedSort, ['best', 'newest', 'oldest'], 'order');
      return services.settings.setPrefs(change, { agent: agent() });
    },
    async '/api/reading/'(body) {
      const change: { paused?: boolean; everyMinutes?: number } = {};
      if (body.paused !== undefined) change.paused = boolOf(body.paused, 'Say whether reading is paused.');
      if (body.everyMinutes !== undefined) {
        const every = body.everyMinutes;
        if (typeof every !== 'number' || !Number.isInteger(every) || every < 5 || every > 1440) throw bad('Mera News reads every 5 to 1440 minutes.');
        change.everyMinutes = every;
      }
      return statusReply(await services.reading.set(change));
    },
    '/api/reading/now/': async () => ({ result: await services.reading.readNow() }),
    async '/api/notify/'(body) {
      const change: NotifyChange = {};
      if (body.ntfy !== undefined) change.ntfy = notifier(body.ntfy);
      if (body.webhook !== undefined) change.webhook = notifier(body.webhook);
      await services.settings.setNotify(change);
      // The pod reads its notifiers at start.
      return { set: true, restart: askLauncher({ meraNews: 'restart' }) ? 'now' : 'manual' };
    },
    // POST because the file's own sentence comes from the page.
    '/api/data/export/': async (body) => services.settings.exportHistory(textOf(body.windowNote, 1, 500, 'The note')),
    '/api/data/clear/': async (body) => services.settings.clear(oneOf(body.what, ['profile', 'history', 'feed'], 'choice')),
  };
  return { reads, writes };
}

/** Mera News's own version, null when it was not installed with the one command. */
function version(): string | null {
  return readLauncherState(appHome()).update?.current || null;
}

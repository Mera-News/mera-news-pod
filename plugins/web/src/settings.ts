// What the settings pages and the first run read: how the pod is, and where the person is in setup.
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { PodServices } from 'mera-news-pod/plugin-api';
import { AGENT_MARK, appHome, readLauncherState } from './app-home';
import type { createFirstRun } from './first-run';

type Routes<A> = Record<string, (a: A) => Promise<unknown>>;

export function createSettings(services: PodServices, deps: { dataDir: string; firstRun: ReturnType<typeof createFirstRun> }) {
  /** An AI app is connected, also while there is an AI service. */
  const agent = () => existsSync(path.join(deps.dataDir, AGENT_MARK));
  const reads: Routes<URLSearchParams> = {
    '/api/status/': async () => {
      const status = await services.reading.status();
      return { ...status, agent: agent(), version: version(), firstRun: deps.firstRun.read(status) };
    },
  };
  const writes: Routes<Record<string, unknown>> = {};
  return { reads, writes };
}

/** Mera News's own version, null when it was not installed with the one command. */
function version(): string | null {
  return readLauncherState(appHome()).update?.current || null;
}

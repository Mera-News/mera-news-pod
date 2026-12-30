// Where the person is in the first run, kept in the plugin's data folder so a reload picks it up.
import fs from 'node:fs';
import path from 'node:path';
import type { PodStatus } from 'mera-news-pod/plugin-api';
import { AGENT_MARK } from './app-home';
import { NewsError } from './news';
import type { FirstRunStep } from './reply-types';

export type { FirstRunStep };
export const FIRST_RUN_STEPS: readonly FirstRunStep[] = ['welcome', 'source', 'starters', 'ai', 'login', 'setup', 'done'];

export function createFirstRun(dataDir: string, write: (file: string, text: string) => void) {
  const file = path.join(dataDir, 'first-run.json');
  const saved = (status: Pick<PodStatus, 'counts' | 'ai'>): FirstRunStep => {
    try {
      const step = (JSON.parse(fs.readFileSync(file, 'utf8')) as { step?: unknown }).step;
      // An older version's profile step is setup now.
      if (step === 'profile') return 'setup';
      if ((FIRST_RUN_STEPS as readonly unknown[]).includes(step)) return step as FirstRunStep;
    } catch {
      // no file or an unreadable one: migrate below
    }
    return status.counts.facts > 0 || status.ai ? 'done' : 'welcome';
  };
  return {
    /** The saved step. With no file, a pod that already has facts or an AI service has been set up (done); a new one starts at the welcome.
     *  With an agent connected, the AI step is left out: the agent picks the news. */
    read(status: Pick<PodStatus, 'counts' | 'ai'>): { step: FirstRunStep } {
      const step = saved(status);
      return { step: step === 'ai' && !status.ai && fs.existsSync(path.join(dataDir, AGENT_MARK)) ? 'login' : step };
    },
    writes: {
      async '/api/first-run/'(body: Record<string, unknown>) {
        if (!(FIRST_RUN_STEPS as readonly unknown[]).includes(body.step)) throw new NewsError('bad_input', 'This step is not known.', 'Reload the page and try again.');
        write(file, `${JSON.stringify({ step: body.step })}\n`);
        return { step: body.step };
      },
    } as Record<string, (body: Record<string, unknown>) => Promise<unknown>>,
  };
}

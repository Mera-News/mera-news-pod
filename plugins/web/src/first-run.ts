// Where the person is in the first run, kept in the plugin's data folder so a reload picks it up.
import fs from 'node:fs';
import path from 'node:path';
import type { PodStatus } from 'mera-news-pod/plugin-api';
import { AGENT_MARK } from './app-home';
import { NewsError } from './news';

export const FIRST_RUN_STEPS = ['source', 'starters', 'ai', 'profile', 'login', 'done'] as const;
export type FirstRunStep = (typeof FIRST_RUN_STEPS)[number];

export function createFirstRun(dataDir: string, write: (file: string, text: string) => void) {
  const file = path.join(dataDir, 'first-run.json');
  const saved = (status: Pick<PodStatus, 'counts' | 'ai'>): FirstRunStep => {
    try {
      const step = (JSON.parse(fs.readFileSync(file, 'utf8')) as { step?: unknown }).step;
      if ((FIRST_RUN_STEPS as readonly unknown[]).includes(step)) return step as FirstRunStep;
    } catch {
      // no file or an unreadable one: migrate below
    }
    return status.counts.facts > 0 || status.ai ? 'done' : 'source';
  };
  return {
    /** The saved step. With no file, a pod that already has facts or an AI service has been set up (done); a new one starts at the source.
     *  With an agent connected, the AI and profile steps are left out: the agent picks the news and asks about the person. */
    read(status: Pick<PodStatus, 'counts' | 'ai'>): { step: FirstRunStep; agent?: true } {
      const step = saved(status);
      if (status.ai || !fs.existsSync(path.join(dataDir, AGENT_MARK))) return { step };
      return { step: step === 'ai' || step === 'profile' ? 'login' : step, agent: true };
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

// The questions of a first setup, as the Mera News app asks them: where the person is, which questions
// their case has and what each has so far. The step and the done mark are the app's own settings rows,
// so a reload or a restart comes back to the same question.
import type { PodServices, SetupState, SetupStep } from '../plugin-api';
import type { AreaDeps } from './area';
import { client } from './client';
import { PodError } from './ledger';
import { readPref, writePref } from './prefs';

const STEPS: readonly SetupStep[] = ['live', 'trust', 'follow', 'facts', 'feed', 'ending'];

/** Ids an older version stored, as the app's OLD_STEPS maps them. The app's trial and reminder pages are not asked here. */
const OLD_STEPS = new Map<string, SetupStep>([
  ['world', 'live'],
  ['country', 'live'],
  ['alsoRead', 'trust'],
  ['sources', 'trust'],
  ['followIntro', 'follow'],
  ['follow1', 'follow'],
  ['follow2', 'follow'],
  ['explorePage', 'follow'],
  ['storiesPage', 'facts'],
  ['trial', 'facts'],
  ['profilePage', 'ending'],
  ['notifications', 'ending'],
]);

/** About you needs something that reads a fact; the Feed question needs an AI service that fills the Feed. */
const stepsFor = (ai: boolean, agent: boolean) => STEPS.filter((s) => (s === 'facts' ? ai || agent : s === 'feed' ? ai : true));

/** The stored step, moved past the questions this person has nothing to answer. */
function stepOf(row: string | null, steps: readonly SetupStep[], facts: number): SetupStep {
  let at = STEPS.indexOf(row as SetupStep);
  if (at < 0) at = STEPS.indexOf(OLD_STEPS.get(row ?? '') ?? 'live');
  // The last page is in every case and is never passed over.
  while (!steps.includes(STEPS[at]) || (STEPS[at] === 'feed' && !facts)) at++;
  return STEPS[at];
}

/** Towns, plus countries that have no town tab. A region's tab never counts: one pick makes up to three tabs. */
function placesAdded(ids: readonly string[]): number {
  const towns = ids.filter((id) => id.startsWith('place:') && !id.endsWith('|'));
  const withTown = new Set(towns.map((id) => `country:${id.slice('place:'.length).split('|')[0]}`));
  return towns.length + ids.filter((id) => id.startsWith('country:') && !withTown.has(id)).length;
}

const gate = () => client<{ isOnboardingDone(): Promise<boolean>; markOnboardingStarted(): Promise<void> }>('onboarding-data/done');
const facts = () => client<{ getFacts(): Promise<unknown[]> }>('database/services/fact-service').getFacts();

export function createSetup(deps: AreaDeps): { setup: PodServices['setup']; clear?(): void; stop?(): void } {
  const setup: PodServices['setup'] = {
    async state({ agent }): Promise<SetupState> {
      const saved = (await facts()).length;
      // Without this mark the client would end setup by itself at the first saved fact. It never changes a
      // saved mark, and an install that already has facts and no mark stays done.
      if (!saved) await gate().markOnboardingStarted();
      const done = await gate().isOnboardingDone();
      const ai = deps.hasAi();
      const steps = stepsFor(ai, agent);
      const [row, tabs, followed] = await Promise.all([readPref('onboarding_step'), deps.services.explore.tabs(), deps.services.followed.list()]);
      return {
        done,
        step: stepOf(row, steps, saved),
        steps,
        added: { live: placesAdded(tabs.places.map((t) => t.id)), trust: tabs.publications.length, follow: followed.stories.length, facts: saved },
        ai,
        agent,
      };
    },

    async go(step, o) {
      if (!STEPS.includes(step)) throw new PodError('bad_input', 'That is not a setup question.', 'pass a step that setup.state names');
      const now = await setup.state(o);
      // A tab left open after setup ended must not start it again.
      if (now.done) return now;
      const at = stepOf(step, now.steps, now.added.facts);
      await writePref('onboarding_step', at);
      return { ...now, step: at };
    },

    async finish({ agent }) {
      await deps.services.onboarding.finish();
      if (deps.hasAi() || agent) return { open: 'feed' };
      // With nothing to fill the Feed, the site opens on Explore.
      await writePref('startup_tab', 'world');
      return { open: 'explore' };
    },
  };
  return { setup };
}

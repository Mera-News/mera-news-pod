// What setup's card says, where Back and Continue lead and which screen each question stands on. Pure.
import type { Tab } from './address';
import type { SetupState, SetupStep } from './api';
import { t } from './i18n';

export type Question = Exclude<SetupStep, 'ending'>;
/** Blue while it asks, green once something is added, crimson at "are you sure". */
export type Tone = 'ask' | 'added' | 'sure';

const WORDS: Record<Question, { ask: string; sure?: string; added?: string }> = {
  live: { ask: 'onboarding.v2.country.newsSentence', sure: 'onboarding.v2.card.skipPlaces', added: 'onboarding.v2.card.placesAdded' },
  trust: { ask: 'onboarding.v2.sources.sentence', sure: 'onboarding.v2.card.skipPublications', added: 'onboarding.v2.card.publicationsAdded' },
  follow: { ask: 'onboarding.v2.card.stories', sure: 'onboarding.v2.card.skipStories', added: 'onboarding.v2.card.storiesFollowed' },
  facts: { ask: 'onboarding.v2.card.profile', sure: 'onboarding.v2.card.skipProfile', added: 'onboarding.v2.card.factsAdded' },
  feed: { ask: 'onboarding.v2.card.feed' },
};

export const SCREEN: Record<Question, string> = {
  live: '/explore/?side=places',
  trust: '/explore/?side=publications',
  follow: '/stories/',
  facts: '/?page=profile',
  feed: '/',
};

/** The tab the card's arrow points at. */
export const TAB_OF: Record<Question, Tab> = { live: 'world', trust: 'world', follow: 'stories', facts: 'feed', feed: 'feed' };

/** Whether the question's screen is already open, so moving there would only drop what the page added to the address. */
export function onScreen(step: Question, path: string, search: string): boolean {
  const [to, query] = SCREEN[step].split('?');
  if (path.replace(/\/?$/, '/') !== to) return false;
  const want = new URLSearchParams(query);
  const has = new URLSearchParams(search);
  // Explore without a side opens the question's own.
  return to === '/explore/' ? (has.get('side') ?? want.get('side')) === want.get('side') : has.get('page') === want.get('page');
}

const countOf = ({ step, added }: SetupState) => (step === 'live' || step === 'trust' || step === 'follow' || step === 'facts' ? added[step] : 0);

export function cardOf(state: SetupState & { step: Question }, asked: boolean) {
  const words = WORDS[state.step];
  const added = countOf(state);
  const tone: Tone = added ? 'added' : asked && words.sure ? 'sure' : 'ask';
  const key = tone === 'added' ? words.added! : tone === 'sure' ? words.sure! : words.ask;
  const questions = state.steps.filter((s) => s !== 'ending');
  return {
    // The app's sentence has a blank that setup's card does not fill.
    line: t(key, tone === 'added' ? { count: added } : undefined).replace('{blank}', '').trim(),
    more: state.step === 'facts' && tone === 'ask' ? t(state.ai ? 'onboarding.v2.card.profileMore' : 'web.setup.factsAgent') : null,
    tone,
    added,
    current: questions.indexOf(state.step) + 1,
    total: questions.length,
  };
}

/** One question back or on; null past either end. Without a fact the Feed question is passed over, and the last page has no Back. */
export function neighbour(state: SetupState, by: 1 | -1): SetupStep | null {
  if (state.step === 'ending') return null;
  const steps = state.steps.filter((s) => s !== 'feed' || s === state.step || state.added.facts > 0);
  return steps[steps.indexOf(state.step) + by] ?? null;
}

/** What Continue does: ask "are you sure", go to a step, or end setup. */
export function onContinue(state: SetupState, asked: boolean): 'sure' | 'finish' | SetupStep {
  if (state.step !== 'ending' && !asked && WORDS[state.step].sure && !countOf(state)) return 'sure';
  return neighbour(state, 1) ?? 'finish';
}

/** The last page's things to try: icon and words. They only name things. */
export const ENDING: [string, string][] = [
  ['bookmark-border', 'savedSuggestions.saveAction'],
  ['ios-share', 'articleDetail.share'],
  ['insights', 'nav.page.stats'],
  ['file-download', 'savedExport.shareDialogTitle'],
  ['history', 'manageData.exportHistoryTitle'],
];

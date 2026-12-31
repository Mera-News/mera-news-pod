// Which first-run screen comes when. The pod holds the step; these only read it.
import type { FirstRunStep, KeepRunningReply } from '@/lib/api';

export type Screen = 'welcome' | 'source' | 'ai' | 'login';
export const SCREENS: readonly Screen[] = ['welcome', 'source', 'ai', 'login'];
export const NEXT: Record<Screen, FirstRunStep> = { welcome: 'source', source: 'ai', ai: 'login', login: 'setup' };

/** Null: nothing is left to ask here, setup's questions stand over the real pages. */
export const screenFor = (step: FirstRunStep): Screen | null => (step === 'setup' || step === 'done' ? null : step === 'starters' ? 'source' : step);

/** No Back to the welcome: there is nothing on it to change. With an agent and no AI service the pod has no AI step to go back to. */
export const backOf = (screen: Screen, who: { ai: unknown; agent: boolean }): Screen | null =>
  screen === 'ai' ? 'source' : screen === 'login' ? (who.agent && !who.ai ? 'source' : 'ai') : null;

export const asksLogin = (asked: boolean, keep: Pick<KeepRunningReply, 'available' | 'on'> | null): boolean => !asked && keep?.available === 'yes' && !keep.on;

/** The line under the count. The news server on this computer holds the chosen publications, not the world's. */
export const publishedKey = (own: boolean, count: number | null | undefined) =>
  own ? (count ? 'web.start.ai.fromYours' : 'web.start.ai.fromYoursNoCount') : count ? 'onboarding.v2.trial.published' : 'onboarding.v2.trial.publishedNoCount';

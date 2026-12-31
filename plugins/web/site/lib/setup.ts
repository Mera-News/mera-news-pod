'use client';

import { useSyncExternalStore } from 'react';
import type { SetupState, SetupStep } from './api';
import { t } from './i18n';
import { toast } from './toast';

export type Area = 'explore.add' | 'explore.list' | 'explore.tabs' | 'stories.follow' | 'stories.list' | 'profile.add' | 'profile.facts' | 'feed.list' | 'dialog' | 'nav' | 'other';
/** `next` is lit, `open` works, `off` is dimmed and takes no click. */
export type AreaLevel = 'next' | 'open' | 'off';

const WORKS: Record<SetupStep, { next?: Area; open: Area[] }> = {
  live: { next: 'explore.add', open: ['explore.tabs', 'explore.list'] },
  trust: { next: 'explore.add', open: ['explore.tabs', 'explore.list'] },
  follow: { next: 'stories.follow', open: ['stories.list', 'dialog'] },
  facts: { next: 'profile.add', open: ['profile.facts', 'dialog'] },
  feed: { open: ['feed.list'] },
  ending: { open: [] },
};

/** `dialog`: a step or a dialog is open now. */
export function areaLevel(area: Area, { step, added }: Pick<SetupState, 'step' | 'added'>, dialog: boolean): AreaLevel {
  const { next, open } = WORKS[step];
  if (area !== next) return open.includes(area) ? 'open' : 'off';
  // A light that has done its work goes out; the control still works.
  if ((step === 'live' && added.live > 0) || ((step === 'follow' || step === 'facts') && dialog)) return 'open';
  return 'next';
}

interface Now {
  /** Setup runs, but the pod has not said where it is yet: everything is shut until then. */
  waiting: boolean;
  state: SetupState | null;
  dialogs: number;
}
const OFF: Now = { waiting: false, state: null, dialogs: 0 };
let now = OFF;
const listeners = new Set<() => void>();
const set = (next: Now) => {
  now = next;
  listeners.forEach((l) => l());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const useNow = () =>
  useSyncExternalStore(
    subscribe,
    () => now,
    () => OFF,
  );

/** The setup host only: the pod's newest answer, 'waiting' before the first one, or null when setup is over. A finished one turns it off too. */
export const showSetup = (state: SetupState | 'waiting' | null) => set({ ...now, waiting: state === 'waiting', state: state === 'waiting' || state?.done ? null : state });

/** SetupArea only: a step or a dialog opened. Returns what to call when it closes. */
export function dialogOpened(): () => void {
  set({ ...now, dialogs: now.dialogs + 1 });
  return () => set({ ...now, dialogs: now.dialogs - 1 });
}

/** What an area may do now; null outside setup. */
export function useArea(area: Area): AreaLevel | null {
  const { waiting, state, dialogs } = useNow();
  return state ? areaLevel(area, state, dialogs > 0) : waiting ? 'off' : null;
}

export interface Setup {
  on: boolean;
  step: SetupStep | null;
  state: SetupState | null;
  /** Call it in the click, never while drawing: in setup it says why nothing opens and answers true. */
  blocked(what: 'article' | 'story' | 'tab' | 'publication'): boolean;
}

function blocked(what: 'article' | 'story' | 'tab' | 'publication') {
  if (!now.state && !now.waiting) return false;
  toast({ tone: 'info', title: t(`onboarding.v2.locked.${what}`) });
  return true;
}

export function useSetup(): Setup {
  const { waiting, state } = useNow();
  return { on: waiting || state !== null, step: state?.step ?? null, state, blocked };
}

'use client';

import { useMemo } from 'react';
import { useApi, usePost } from '@/components/session';

// The pod's /api/onboarding/* routes, typed as the pod's onboarding service answers them.

/** What onboarding has saved so far. */
export interface OnboardingCounts {
  /** Alpha-2 of the home country, null before the country step. */
  country: string | null;
  follows: number;
  facts: number;
  sources: number;
}

export type Slot = 'follow1' | 'follow2' | 'fact1' | 'fact2';

export interface OnboardingState {
  done: boolean;
  step: string;
  counts: OnboardingCounts;
  /** The follow (story id) or fact (fact id) each page holds. */
  slots: Partial<Record<Slot, string>>;
  /** The pages in order, without notifications. */
  steps: string[];
  dotCount: number;
  /** Example profile lines for an empty fact page. */
  samples: string[];
}

/** A headline and a link out, never any article text. */
export interface OnboardingCard {
  key: string;
  kind: 'headline' | 'row';
  title: string;
  titleEn?: string;
  link: string;
  publisher: string;
  publishedAt: string;
  image?: string;
  language: string;
}

export interface OnboardingGroup {
  key: string;
  kind: 'world' | 'country' | 'follow' | 'fact';
  subject?: string;
  storyId?: string;
  factId?: string;
  status: 'loading' | 'ready' | 'empty' | 'offline' | 'error';
  cards: OnboardingCard[];
  createdAt: number;
}

export interface CountryHit {
  alpha2: string;
  alpha3: string;
  name: string;
}

export interface FollowOption {
  label: string;
  search: string;
  own?: true;
}

export interface FactCardPlan {
  questionnaireAttribute: string | null;
  skillId: string | null;
  isReplace: boolean;
  acceptBlocked: boolean;
  canKeepBoth: boolean;
  keepBothOffered: boolean;
}

export interface FactCard {
  cardId: string;
  options: string[];
  roles: { landing: boolean; skillId: string | null; asTyped: boolean }[];
  topSkillId: string | null;
  plans: FactCardPlan[];
  replaces: { statement: string; topicCount: number; attribute: string | null } | null;
}

export interface Outlet {
  id: string;
  name: string;
  countryCode: string;
  starred: boolean;
}

type Get = <T>(path: string) => Promise<T>;
type Post = <T>(path: string, body: object) => Promise<T>;

const q = (value: string) => encodeURIComponent(value);

/** Every onboarding route as a call; `get` and `post` carry this tab's session. */
export function onboardingApi(get: Get, post: Post) {
  const base = '/api/onboarding/';
  return {
    state: () => get<OnboardingState>(`${base}state/`),
    start: () => post<OnboardingState>(`${base}start/`, {}),
    go: (step: string) => post<OnboardingState>(`${base}go/`, { step }),
    finish: () => post<{ done: true }>(`${base}finish/`, {}),
    countries: (query: string, region?: string) =>
      get<{ countries: CountryHit[] }>(`${base}countries/?q=${q(query)}${region && /^[A-Z]{2}$/.test(region) ? `&region=${region}` : ''}`),
    saveCountry: (alpha2: string) => post<{ counts: OnboardingCounts }>(`${base}country/`, { alpha2 }),
    news: () => get<{ groups: OnboardingGroup[] }>(`${base}news/`),
    hot: () => get<{ rows: string[] | null; loading: boolean; fromMera: boolean }>(`${base}hot/`),
    followOptions: (typed: string) => get<{ options: FollowOption[] }>(`${base}follow-options/?q=${q(typed)}`),
    follow: (slot: 'follow1' | 'follow2', choice: { label: string; search: string }) => post<{ storyId: string }>(`${base}follow/`, { slot, ...choice }),
    factCard: (typed: string) => get<FactCard>(`${base}fact-card/?q=${q(typed)}`),
    addFact: (card: string, option: number, mode: 'replace-or-add' | 'keep-both') =>
      post<{ outcome: 'added' | 'kept-both' | 'replaced'; factId: string; statement: string }>(`${base}fact/`, { card, option, mode }),
    takeBackFact: (factId: string) => post<{ removed: true }>(`${base}fact/take-back/`, { factId }),
    confirmFact: (slot: 'fact1' | 'fact2', factId: string) => post<{ confirmed: true }>(`${base}fact/confirm/`, { slot, factId }),
    topics: (factId: string) => get<{ status: 'pending' | 'done' | 'error'; topics: { id: string; text: string }[] }>(`${base}topics/?fact=${q(factId)}`),
    removeTopic: (topicId: string) => post<{ removed: true }>(`${base}topics/remove/`, { topicId }),
    undoRemoveTopic: (topicId: string) => post<{ undone: boolean }>(`${base}topics/undo/`, { topicId }),
    moreTopics: (factId: string, skillId?: string) => post<{ added: number }>(`${base}topics/more/`, { factId, ...(skillId ? { skillId } : {}) }),
    retryTopics: (factId: string, skillId?: string) => post<{ retrying: true }>(`${base}topics/retry/`, { factId, ...(skillId ? { skillId } : {}) }),
    outlets: () => get<{ outlets: Outlet[]; loading: boolean }>(`${base}outlets/`),
    searchSources: (query: string) =>
      get<{ publishers: (Outlet & { countryName: string | null })[] }>(`${base}sources/search/?q=${q(query)}`),
    toggleSource: (source: { publisherId: string; name: string; countryCode: string }) =>
      post<{ starred: boolean; counts: OnboardingCounts }>(`${base}sources/toggle/`, source),
  };
}

export type OnboardingApi = ReturnType<typeof onboardingApi>;

/** The onboarding routes with this tab's session. */
export function useOnboardingApi(): OnboardingApi {
  const get = useApi();
  const post = usePost();
  return useMemo(() => onboardingApi(get, post), [get, post]);
}

/** What the flow hands each ask page. */
export interface StepProps {
  state: OnboardingState;
  /** Which of the two follow or fact pages this is. */
  nth?: 1 | 2;
  /** A save landed: the flow reads state() again. */
  onSaved: () => void;
  /** Move to the next page. */
  onDone: () => void;
}

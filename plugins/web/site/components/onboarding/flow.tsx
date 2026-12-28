'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi, type Status } from '@/components/session';
import { ContinueHost } from '@/components/onboarding/continue';
import { CountryStep } from '@/components/onboarding/country-step';
import { FactNews } from '@/components/onboarding/fact-news';
import { FactsStep } from '@/components/onboarding/facts-step';
import { FollowStep } from '@/components/onboarding/follow-step';
import { IntroStep, MessageStep } from '@/components/onboarding/message-step';
import { WorldStep } from '@/components/onboarding/news-pane';
import { SourcesStep } from '@/components/onboarding/sources-step';
import { OnboardingTopBar } from '@/components/onboarding/top-bar';
import { useOnboardingApi, type OnboardingCounts, type OnboardingState } from '@/lib/onboarding';
import { t } from '@/lib/onboarding-copy';

// Mirrors of the client's steps.ts, over the pod's own step list (`state().steps`).

/** The dots: each ask page and the news page after it share one; message pages have none. */
const DOT: Record<string, number> = { world: 1, country: 2, follow1: 3, follow2: 4, fact1: 5, fact1News: 5, fact2: 6, fact2News: 6, sources: 7 };
/** Where Skip leads; only these pages have Skip. Sources is last, so its Skip finishes. */
const SKIP: Record<string, string> = { follow2: 'factsIntro', fact2: 'recap', sources: '' };
/** A fact news page whose fact is gone reads as its ask page. */
const resolve = (step: string, counts: OnboardingCounts) =>
  step === 'fact1News' && counts.facts < 1 ? 'fact1' : step === 'fact2News' && counts.facts < 2 ? 'fact2' : step;

const ownStore = (s: Status) => /^127\.0\.0\.1:\d{1,5}$/.test(s.dataServer.host);

/**
 * The profile onboarding the app runs, page by page, on the pod's onboarding service: the world's news,
 * country, one or two follows, one or two facts with their news, a recap and sources (left out when
 * the news comes from this computer's own sources store; notifications never show). Each move is
 * stored, so it resumes where it was left. Back on the first page calls `onBack`; the last page's
 * Continue or Skip finishes and calls `onDone`.
 */
export function OnboardingFlow({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const api = useOnboardingApi();
  const get = useApi();
  const [state, setState] = useState<OnboardingState | null>(null);
  const [steps, setSteps] = useState<string[] | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const finishing = useRef(false);
  const backHook = useRef<(() => boolean) | null>(null);
  const setBackHook = useCallback((hook: (() => boolean) | null) => {
    backHook.current = hook;
  }, []);

  // Resume once state() and the status have answered, never on a false zero.
  useEffect(() => {
    let live = true;
    setFailed(false);
    void (async () => {
      try {
        const [first, status] = await Promise.all([api.state(), get<Status>('/api/status/').catch(() => null)]);
        const nothingYet = !first.counts.country && !first.counts.follows && !first.counts.facts && !first.counts.sources;
        const s = first.step === 'world' && nothingYet ? await api.start() : first;
        if (!live) return;
        const list = s.steps.filter((x) => x !== 'notifications' && !(x === 'sources' && status && ownStore(status)));
        setState(s);
        setSteps(list);
        // A stored page this site does not show (sources on the own store) resumes at the last one it does.
        setStep(list.includes(s.step) ? resolve(s.step, s.counts) : list[list.length - 1]);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [api, get, attempt]);

  const reload = useCallback(() => {
    api.state().then(setState, () => {});
  }, [api]);

  const finish = useCallback(async () => {
    if (finishing.current) return;
    finishing.current = true;
    try {
      await api.finish();
      onDone();
    } catch {
      // Stays on the page: Continue or Skip asks again.
    } finally {
      finishing.current = false;
    }
  }, [api, onDone]);

  const goTo = useCallback(
    (next: string) => {
      backHook.current = null;
      setStep(next);
      window.scrollTo({ top: 0 });
      api.go(next).then(setState, () => {});
    },
    [api],
  );

  if (failed) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-24">
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="h-11 rounded-full border px-5 text-[15px] font-medium transition-colors hover:border-primary/60">
          {t('auth.tryAgain')}
        </button>
      </div>
    );
  }
  if (!state || !steps || !step) {
    return (
      <div role="progressbar" aria-label={t('common.loading')} className="flex justify-center py-24">
        {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server */}
        <img src="/mark.png" alt="" width={64} height={64} className="size-16 animate-pulse rounded-[16px] motion-reduce:animate-none" />
      </div>
    );
  }

  const at = steps.indexOf(step);
  const next = () => (at + 1 < steps.length ? goTo(steps[at + 1]) : void finish());
  const back = () => {
    if (backHook.current?.()) return;
    if (at <= 0) return onBack();
    goTo(resolve(steps[at - 1], state.counts));
  };
  const skipTo = Object.hasOwn(SKIP, step) ? SKIP[step] : undefined;
  const onSkip = skipTo === undefined ? undefined : () => (skipTo && steps.includes(skipTo) ? goTo(skipTo) : void finish());
  const nth = step === 'follow2' || step === 'fact2' || step === 'fact2News' ? 2 : 1;
  const props = { state, nth, onSaved: reload, onDone: next } as const;

  const page = (() => {
    switch (step) {
      case 'followIntro':
      case 'factsIntro':
        return <IntroStep which={step} onNext={next} onBack={back} />;
      case 'recap':
        return (
          <MessageStep
            line={t('onboarding.v2.recap.line', {
              stories: t('onboarding.v2.recap.stories', { count: state.counts.follows }),
              facts: t('onboarding.v2.recap.facts', { count: state.counts.facts }),
            })}
            button={t('onboarding.v2.recap.continue')}
            onNext={next}
            onBack={back}
          />
        );
      case 'world':
        return <WorldStep onDone={next} />;
      case 'country':
        return <CountryStep {...props} />;
      case 'follow1':
      case 'follow2':
        return <FollowStep {...props} />;
      case 'fact1':
      case 'fact2':
        return <FactsStep {...props} onBackHook={setBackHook} />;
      case 'fact1News':
      case 'fact2News':
        return <FactNews {...props} />;
      case 'sources':
        return <SourcesStep {...props} />;
      default:
        return null;
    }
  })();

  const dot = DOT[step];
  const dots = steps.filter((s) => DOT[s] !== undefined).reduce((n, s) => Math.max(n, DOT[s]), 0);
  return (
    <ContinueHost>
      <div key={step} className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-6 pt-4 max-md:px-5">
        {dot !== undefined && <OnboardingTopBar page={dot} total={dots} onBack={back} onSkip={onSkip} />}
        {page}
      </div>
    </ContinueHost>
  );
}

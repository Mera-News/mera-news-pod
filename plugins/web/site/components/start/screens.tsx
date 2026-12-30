'use client';

import { useEffect, useState } from 'react';
import { AiTeach } from '@/components/ai-teach';
import { OnboardingFlow } from '@/components/onboarding/flow';
import { ApiError, useApi, usePost, type Status } from '@/components/session';
import { NewsSourceChooser, StarterPicker } from '@/components/settings/news-source';
import { Button } from '@/components/ui/button';

export type Step = 'source' | 'starters' | 'ai' | 'profile' | 'login';
export const STEPS: Step[] = ['source', 'starters', 'ai', 'profile', 'login'];
/** The page number of 4: the starters screen belongs to the first. */
export const pageOf = (s: Step) => (s === 'starters' ? 1 : STEPS.indexOf(s) + (s === 'source' ? 1 : 0));

const H = 'text-[22px] font-bold tracking-[-0.01em]';

interface NewsSource {
  kind: 'mera' | 'own' | 'other';
  keySaved: boolean;
}

/** Screen 1: where the news comes from, and for the person's own sources, the first ones. */
export function SourceScreen({ starters, go }: { starters: boolean; go: (s: Step) => void }) {
  const get = useApi();
  const [source, setSource] = useState<NewsSource | null>(null);
  const load = () =>
    get<NewsSource>('/api/news-source/').then(
      (s) => {
        setSource(s);
        // Own sources are saved before the restart, so a page that comes back from it resumes at the starters.
        if (s.kind === 'own' && !starters) go('starters');
      },
      // The chooser asks again and says what went wrong.
      () => setSource({ kind: 'other', keySaved: false }),
    );
  useEffect(() => void load(), [get]);

  if (starters) {
    return (
      <>
        <h1 className={H}>Pick where your news comes from</h1>
        <StarterPicker onDone={() => go('ai')} />
      </>
    );
  }
  if (!source) return <div aria-busy aria-hidden className="h-6 w-1/3 animate-pulse rounded bg-muted" />;
  if (source.kind === 'mera' && source.keySaved) {
    return (
      <>
        <p className={H}>Your news comes from Mera News.</p>
        <Button className="self-start" onClick={() => go('ai')}>
          Next
        </Button>
      </>
    );
  }
  return (
    <>
      <h1 className={H}>Where should your news come from?</h1>
      <NewsSourceChooser onSaved={() => void get<NewsSource>('/api/news-source/').then((s) => (s.kind === 'mera' ? go('ai') : s.kind === 'own' ? go('starters') : undefined), () => undefined)} />
    </>
  );
}

/** Screen 2: the AI service. */
export function AiScreen({ status, go }: { status: Status; go: (s: Step) => void }) {
  if (status.ai) {
    return (
      <>
        <p className={H}>
          Your AI is {status.ai.model} on {status.ai.host}.
        </p>
        <Button className="self-start" onClick={() => go('profile')}>
          Next
        </Button>
      </>
    );
  }
  return (
    <>
      <h1 className={H}>Add an AI</h1>
      <AiTeach onDone={() => go('profile')} onSkip={() => go('login')} onConnected={() => go('login')} />
    </>
  );
}

/** Screen 3: the app's onboarding. Skipped without an AI, or when it was finished. */
export function ProfileScreen({ status, go }: { status: Status; go: (s: Step) => void }) {
  const get = useApi();
  const skip = !status.ai;
  const [done, setDone] = useState<boolean | null>(null);
  useEffect(() => {
    if (skip) return;
    get<{ done: boolean }>('/api/onboarding/state/').then((s) => setDone(s.done), () => setDone(false));
  }, [get, skip]);
  const gone = skip || done === true;
  useEffect(() => {
    if (gone) go('login');
  }, [gone, go]);
  if (gone || done === null) return null;
  return <OnboardingFlow onBack={() => go('ai')} onDone={() => go('login')} />;
}

interface KeepRunning {
  available: string;
}

/** Screen 4: start at login, then into the news. */
export function LoginScreen({ agent, finish }: { agent: boolean; finish: () => Promise<void> }) {
  const get = useApi();
  const post = usePost();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    get<KeepRunning>('/api/keep-running/').then((k) => setAvailable(k.available === 'yes'), () => setAvailable(false));
  }, [get]);
  if (available === null) return null;

  const turnOn = async () => {
    setBusy(true);
    setError(null);
    try {
      await post('/api/keep-running/', { on: true });
      setAsked(true);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError('Mera News could not do that.', 'Try again in a minute.'));
    } finally {
      setBusy(false);
    }
  };

  if (available && !asked) {
    return (
      <>
        <h1 className={H}>Start Mera News when your computer starts?</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={busy} onClick={() => void turnOn()}>
            Yes
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => setAsked(true)}>
            Not now
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-[13px]">
            <span className="font-medium">{error.message}</span> <span className="text-muted-foreground">{error.next}</span>
          </p>
        )}
      </>
    );
  }
  return (
    <>
      <h1 className={H}>Mera News is ready.</h1>
      {agent && <p className="max-w-[60ch] text-pretty">Now start a new session in your AI app and say “Set up my Mera News profile”. Your news shows here after that.</p>}
      <Button className="self-start" disabled={busy} onClick={() => { setBusy(true); void finish().finally(() => setBusy(false)); }}>
        {agent ? 'Open Mera News' : 'Show my news'}
      </Button>
    </>
  );
}

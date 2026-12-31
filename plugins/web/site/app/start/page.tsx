'use client';

// The first run before setup: welcome, the news server, an AI, and starting with the computer. No rail; the step is the pod's.
import { Moon, Sun } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { NewsSourceSteps, type Frame } from '@/components/news-server/steps';
import { useConnection, usePost, type ApiError, type Status } from '@/components/session';
import { asError, Problem } from '@/components/settings/ai-form';
import { AiScreen } from '@/components/start/ai';
import { LoginScreen } from '@/components/start/login';
import { backOf, NEXT, screenFor, SCREENS } from '@/components/start/steps';
import { Welcome } from '@/components/start/welcome';
import { IconButton } from '@/components/ui/icon-button';
import type { FirstRunStep } from '@/lib/api';
import { setAppearance } from '@/lib/appearance';
import { t } from '@/lib/i18n';

export default function StartPage() {
  const c = useConnection();
  return c.kind === 'ready' ? <Start status={c.status} /> : null;
}

/** Light or dark, on every screen before there is a Settings page to choose it on. */
function Appearance() {
  const [light, setLight] = useState(() => document.documentElement.dataset.theme === 'light');
  const label = `${t('display.appearanceTitle')}: ${t(light ? 'display.appearanceDark' : 'display.appearanceLight')}`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        setAppearance(light ? 'dark' : 'light');
        setLight(!light);
      }}
      className="col-start-3 inline-flex size-11 cursor-pointer items-center justify-center justify-self-end rounded-full hover:bg-surface"
    >
      {light ? <Moon size={20} strokeWidth={1.8} aria-hidden /> : <Sun size={20} strokeWidth={1.8} aria-hidden />}
    </button>
  );
}

function Start({ status }: { status: Status }) {
  const router = useRouter();
  const post = usePost();
  const screen = screenFor(status.firstRun.step);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const moving = useRef(false);
  // The news server's screens say what the arrow does there, and how far along they are.
  const [frame, setFrame] = useState<Frame>({ back: null, share: 0 });

  // A first run that is past these screens has nothing to show here.
  useEffect(() => {
    if (!screen) router.replace('/');
  }, [screen, router]);

  /** The step is saved in the pod, and the status read after it says which screen it is: a restart, and another tab, stand in the same place. */
  const go = useCallback(
    async (step: FirstRunStep) => {
      if (moving.current) return;
      moving.current = true;
      setBusy(true);
      setError(null);
      try {
        await post('/api/first-run/', { step });
      } catch (e) {
        setError(asError(e));
      }
      moving.current = false;
      setBusy(false);
    },
    [post],
  );
  const next = useCallback(() => void (screen && go(NEXT[screen])), [go, screen]);
  if (!screen) return null;

  const before = backOf(screen, status);
  const back = screen === 'source' ? frame.back : before && (() => void go(before));
  const at = SCREENS.indexOf(screen) + 1;
  const done = screen === 'source' ? at - 1 + frame.share : at;
  // Short screens stand in the middle of a wide window; the news server's screens do it themselves.
  const short = 'flex flex-1 flex-col md:justify-center md:pb-[12vh]';
  return (
    <div className="flex min-h-full flex-col">
      <header className="grid shrink-0 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-3 px-3 pt-3">
        {back && <IconButton icon="arrow-back" label={t('common.back')} disabled={busy} onClick={back} className="size-11" />}
        <div
          role="progressbar"
          aria-label={t('onboarding.v2.top.step', { current: at, total: SCREENS.length })}
          aria-valuemin={1}
          aria-valuemax={SCREENS.length}
          aria-valuenow={at}
          className="col-start-2 h-1 w-full max-w-[240px] justify-self-center rounded-full bg-line"
        >
          <div className="h-full rounded-full bg-ink transition-[width] duration-200 motion-reduce:transition-none [[data-motion=off]_&]:transition-none" style={{ width: `${(done / SCREENS.length) * 100}%` }} />
        </div>
        <Appearance />
      </header>
      {error && (
        <div className="mx-auto w-full max-w-[480px] px-5 pt-3">
          <Problem error={error} />
        </div>
      )}
      {screen === 'welcome' && <Welcome busy={busy} onAgree={next} />}
      {screen === 'source' && <NewsSourceSteps onDone={next} onFrame={setFrame} />}
      {screen === 'ai' && (
        <div className={short}>
          <AiScreen ai={status.ai} onNext={next} />
        </div>
      )}
      {screen === 'login' && (
        <div className={short}>
          <LoginScreen failed={!!error} onNext={next} />
        </div>
      )}
    </div>
  );
}

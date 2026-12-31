'use client';

// "Start Mera News when your computer starts?", then on to setup. Passes itself over where the question has no use.
import { useEffect, useRef, useState } from 'react';
import { LightSwitch } from '@/components/glyphs/mera-mark';
import { asError, Problem } from '@/components/settings/ai-form';
import type { ApiError } from '@/components/session';
import { Button } from '@/components/ui/button';
import { LineSkeleton } from '@/components/ui/skeleton';
import { useRead, useWrite, type Reads } from '@/lib/api';
import { t } from '@/lib/i18n';
import { loginAsked, noteLoginAsked } from '@/lib/news-setup';
import { asksLogin } from './steps';
import { Title } from './title';

/** `failed`: the move on did not save, so a screen that passed itself over needs a way to try again. */
export function LoginScreen({ failed, onNext }: { failed: boolean; onNext: () => void }) {
  const write = useWrite();
  const keep = useRead<Reads['/api/keep-running/']>('/api/keep-running/');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  // Decided once: turning it on must not count as a reason to pass the question over a second time.
  const [asks, setAsks] = useState<boolean | null>(null);
  if (asks === null && !keep.loading) setAsks(asksLogin(loginAsked(), keep.data));
  const passed = useRef(false);
  // The picture answers "Yes": lit while it is pointed at, and drawn once when pressed.
  const [lit, setLit] = useState(false);
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (asks !== false || passed.current) return;
    passed.current = true;
    onNext();
  }, [asks, onNext]);

  const answer = async (on: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (on) await write('/api/keep-running/', { on: true });
      noteLoginAsked();
      onNext();
    } catch (e) {
      setError(asError(e));
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto flex w-full max-w-[40rem] flex-1 flex-col items-center gap-5 px-5 py-6 text-center md:flex-none">
      {asks ? (
        <>
          <LightSwitch size={132} on={lit || pressed} play={pressed} />
          <Title className="md:whitespace-nowrap">{t('web.start.login.question')}</Title>
          <Problem error={error} />
          <div className="mt-auto flex flex-wrap justify-center gap-2 md:mt-4 md:flex-row-reverse">
            <Button variant="text" disabled={busy} onClick={() => void answer(false)}>
              {t('notificationCenter.update.notNow')}
            </Button>
            <Button
              busy={busy}
              onPointerEnter={() => setLit(true)}
              onPointerLeave={() => setLit(false)}
              onFocus={() => setLit(true)}
              onBlur={() => setLit(false)}
              onClick={() => {
                setPressed(true);
                void answer(true);
              }}
            >
              {t('web.start.login.yes')}
            </Button>
          </div>
        </>
      ) : asks === false && failed ? (
        <Button className="mt-auto" onClick={onNext}>
          {t('common.retry')}
        </Button>
      ) : (
        <LineSkeleton />
      )}
    </div>
  );
}

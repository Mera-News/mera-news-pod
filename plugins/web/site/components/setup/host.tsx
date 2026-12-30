'use client';

// Setup over the real pages: reads where the person is, opens the screen of each question, keeps Back and
// Continue, and draws the card or the last page. The question itself lives in the pod, so a reload returns to it.
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Spinner } from '@/components/motion/hex-ring';
import { useApi, useConnection, usePost } from '@/components/session';
import { Button } from '@/components/ui/button';
import { PAGE_AREA } from '@/components/ui/sheet';
import { ApiError, useRead, type SetupState, type SetupStep, type Writes } from '@/lib/api';
import { t } from '@/lib/i18n';
import { showSetup } from '@/lib/setup';
import { cardOf, neighbour, onContinue, onScreen, SCREEN, type Question } from '@/lib/setup-lines';
import { closeSheet } from '@/lib/sheets';
import { toast } from '@/lib/toast';
import { SetupCard } from './card';
import { SetupEnding } from './ending';

/** A quick double click must not act on the question its first click brought in. */
const TAP_LOCK_MS = 350;

export function SetupHost(): ReactNode {
  const connection = useConnection();
  return connection.kind === 'ready' && connection.status.firstRun.step === 'setup' ? <Setup /> : null;
}

/** Escape and the browser's Back do what the card's Back does, while setup is `on`. */
function useBack(back: () => void, on: boolean) {
  const latest = useRef(back);
  latest.current = back;
  useEffect(() => {
    if (!on) return;
    // An entry to pop, so the first Back stays in the site.
    history.pushState(null, '', location.href);
    let returning = false;
    const pop = () => {
      if (!returning) {
        returning = true;
        return history.go(1);
      }
      returning = false;
      latest.current();
    };
    const key = (e: KeyboardEvent) => {
      // A menu or a dialog closes itself first. On the document, so the panes see the key is taken.
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || document.querySelector('[data-overlay]')) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('popstate', pop);
    document.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('popstate', pop);
      document.removeEventListener('keydown', key);
    };
  }, [on]);
}

function Setup() {
  const router = useRouter();
  const get = useApi();
  const post = usePost();
  const read = useRead<SetupState>('/api/setup/', { live: true });
  const [over, setOver] = useState(false);
  const state = read.data;
  const active = state && !state.done && !over ? state : null;
  const step = active?.step;

  // Before the first paint, so the page is never open for a moment.
  const waiting = !state && !over;
  useLayoutEffect(() => {
    showSetup(waiting ? 'waiting' : active);
  }, [active, waiting]);
  useLayoutEffect(() => () => showSetup(null), []);

  const card = active && active.step !== 'ending' ? (active as SetupState & { step: Question }) : null;
  const [askedAt, setAskedAt] = useState<SetupStep | null>(null);
  const asked = !!card && askedAt === card.step;
  const view = card && cardOf(card, asked);
  // Back on a question that was passed over asks it again.
  useEffect(() => setAskedAt(null), [step]);
  // Something added, then all taken back: the question starts again.
  useEffect(() => {
    if (view?.added) setAskedAt(null);
  }, [view?.added]);
  // Typing, opening a step or adding takes "are you sure" back.
  useEffect(() => {
    if (!asked) return;
    const area = document.getElementById(PAGE_AREA);
    const take = () => setAskedAt(null);
    area?.addEventListener('input', take, true);
    area?.addEventListener('click', take, true);
    return () => {
      area?.removeEventListener('input', take, true);
      area?.removeEventListener('click', take, true);
    };
  }, [asked]);

  const lockedUntil = useRef(0);
  useEffect(() => {
    lockedUntil.current = Date.now() + TAP_LOCK_MS;
  }, [step, view?.tone]);
  const busy = useRef(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<ApiError | null>(null);

  const send = async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setFailed(null);
    try {
      await work();
    } catch (e) {
      const error = e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.');
      // The last page covers the toasts, so it says it itself.
      if (step === 'ending') setFailed(error);
      else toast({ tone: 'error', title: t('errors.somethingWentWrong'), body: `${error.message} ${error.next}` });
    } finally {
      busy.current = false;
      setSending(false);
    }
  };
  const go = async (to: SetupStep) => {
    await post<Writes['/api/setup/go/'][1]>('/api/setup/go/', { step: to });
    await read.reload();
  };
  const finish = async () => {
    const { open } = await post<Writes['/api/setup/finish/'][1]>('/api/setup/finish/', {});
    setOver(true);
    router.replace(open === 'explore' ? '/explore/' : '/');
  };
  const locked = () => Date.now() < lockedUntil.current;
  const next = () => {
    if (!active || locked()) return;
    void send(async () => {
      // What was added a moment ago is not in the last answer yet: the change stream gathers for two seconds.
      const now = active.step === 'ending' ? active : await get<SetupState>('/api/setup/');
      // Setup moved on in another tab: this one follows it.
      if (now.step !== active.step) return read.reload();
      const to = onContinue(now, asked);
      if (to === 'finish') return finish();
      if (to !== 'sure') return go(to);
      lockedUntil.current = Date.now() + TAP_LOCK_MS;
      setAskedAt(now.step);
    });
  };
  const previous = active && neighbour(active, -1);
  const back = () => {
    if (previous && !locked()) void send(() => go(previous));
  };
  useBack(back, !!active);

  // Each question on its own screen; a dialog of the one before closes. After useBack: an entry pushed
  // while the router moves would cancel the move.
  useEffect(() => {
    if (!step) return;
    closeSheet();
    if (step !== 'ending' && !onScreen(step, location.pathname, location.search)) router.replace(SCREEN[step]);
  }, [step, router]);

  if (active?.step === 'ending') return <SetupEnding onStart={next} busy={sending} error={failed} />;
  if (card && view) return <SetupCard step={card.step} view={view} busy={sending} onBack={previous ? back : undefined} onContinue={next} />;
  if (state || over) return null;
  return (
    <div className="flex flex-col items-center gap-3 p-4 text-center min-[1024px]:pt-20">
      {read.error ? (
        <>
          <p role="alert" className="text-body text-ink-2">
            {read.error.message} {read.error.next}
          </p>
          <Button variant="outline" size="sm" onClick={() => void read.reload()}>
            {t('common.retry')}
          </Button>
        </>
      ) : (
        <Spinner label={t('common.loading')} />
      )}
    </div>
  );
}

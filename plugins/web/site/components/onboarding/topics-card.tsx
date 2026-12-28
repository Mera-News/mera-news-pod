'use client';

import { Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useOnboardingApi } from '@/lib/onboarding';
import { t } from '@/lib/onboarding-copy';
import { cn } from '@/lib/utils';

const POLL_MS = 2000;
/** The pod's own undo window for a removed topic. */
const UNDO_MS = 5000;

type Status = 'pending' | 'done' | 'error';

/**
 * A fact's topics on its onboarding page: chips that can be removed with a 5 second Undo (never the
 * last one), and "Find more topics". Asked again every 2 seconds while they are being made. If they
 * failed, a retry. `onSettled` says whether Continue may show: the topics are in (or failed) and no
 * search for more is running.
 */
export function TopicsCard({ factId, skillId, onSettled }: { factId: string; skillId?: string; onSettled: (settled: boolean) => void }) {
  const api = useOnboardingApi();
  const [status, setStatus] = useState<Status | null>(null);
  const [topics, setTopics] = useState<{ id: string; text: string }[]>([]);
  const [round, setRound] = useState(0);
  // Removed inside their undo window: shown struck through with Undo. Gone once the window ends.
  const [removing, setRemoving] = useState<Set<string>>(new Set());
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [findingMore, setFindingMore] = useState(false);
  const [moreLine, setMoreLine] = useState<string | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api.topics(factId).then(
        (r) => {
          if (!live) return;
          setStatus(r.status);
          setTopics(r.topics);
          if (r.status === 'pending') timer = setTimeout(load, POLL_MS);
        },
        () => {
          if (live) timer = setTimeout(load, POLL_MS);
        },
      );
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, factId, round]);

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach(clearTimeout);
  }, []);

  const settled = status !== null && status !== 'pending' && !findingMore;
  const report = useRef(onSettled);
  useEffect(() => {
    report.current = onSettled;
  });
  useEffect(() => report.current(settled), [settled]);

  const shown = topics.filter((c) => !gone.has(c.id));
  const liveCount = shown.filter((c) => !removing.has(c.id)).length;

  const without = (set: Set<string>, id: string) => new Set([...set].filter((x) => x !== id));

  const remove = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    try {
      await api.removeTopic(id);
      setRemoving((s) => new Set(s).add(id));
      timers.current.set(
        id,
        setTimeout(() => {
          timers.current.delete(id);
          setRemoving((s) => without(s, id));
          setGone((s) => new Set(s).add(id));
        }, UNDO_MS),
      );
    } catch {
      // The chip stays as it was.
    } finally {
      setBusyId(null);
    }
  };

  const undo = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    try {
      const r = await api.undoRemoveTopic(id);
      setRemoving((s) => without(s, id));
      if (!r.undone) setGone((s) => new Set(s).add(id));
    } catch {
      setRemoving((s) => without(s, id));
      setGone((s) => new Set(s).add(id));
    } finally {
      setBusyId(null);
    }
  };

  const findMore = async () => {
    if (findingMore) return;
    setFindingMore(true);
    setMoreLine(null);
    try {
      const r = await api.moreTopics(factId, skillId);
      setMoreLine(r.added > 0 ? t('chatTopics.added', { count: r.added }) : t('chatTopics.nothingNew'));
      setRound((n) => n + 1);
    } catch {
      setMoreLine(t('chatTopics.moreFailed'));
    } finally {
      setFindingMore(false);
    }
  };

  const retry = async () => {
    setStatus('pending');
    try {
      await api.retryTopics(factId, skillId);
    } finally {
      setRound((n) => n + 1);
    }
  };

  if (status === null || status === 'pending') {
    return (
      <div role="progressbar" aria-label={t('onboarding.v2.topics.thinking')} className="flex flex-wrap gap-2">
        {['w-24', 'w-32', 'w-20', 'w-28'].map((w) => (
          <span key={w} className={`h-9 animate-pulse rounded-full bg-muted motion-reduce:animate-none ${w}`} />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {status === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-[15px]">
          <p className="text-muted-foreground">{t('chatTopics.moreFailed')}</p>
          <button type="button" onClick={() => void retry()} className="h-9 rounded-full border px-4 text-[14px] font-medium transition-colors hover:border-primary/60">
            {t('floatingChat.topicGenRetry')}
          </button>
        </div>
      )}
      {shown.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {shown.map((chip) => {
            const struck = removing.has(chip.id);
            const lastOne = !struck && liveCount <= 1;
            return (
              <li
                key={chip.id}
                className={cn(
                  'flex h-9 max-w-full items-center gap-1 rounded-full border bg-card pr-1 pl-3.5 text-[14px] transition-[opacity] duration-200 starting:opacity-0 motion-reduce:transition-none',
                  lastOne && 'pr-3.5',
                  struck && 'opacity-60',
                )}
              >
                <span className={cn('truncate', struck && 'text-muted-foreground line-through')}>{chip.text}</span>
                {!lastOne && (
                  <button
                    type="button"
                    disabled={busyId === chip.id}
                    onClick={() => void (struck ? undo(chip.id) : remove(chip.id))}
                    aria-label={struck ? `${t('topicPlan.undo')} ${chip.text}` : `Remove ${chip.text}`}
                    className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    {struck ? <Undo2 aria-hidden className="size-3.5" /> : <X aria-hidden className="size-3.5" />}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {moreLine && !findingMore && (
        <p aria-live="polite" className="text-[14px] text-muted-foreground">
          {moreLine}
        </p>
      )}
      {status !== 'error' && (
        <button
          type="button"
          onClick={() => void findMore()}
          disabled={findingMore}
          className="h-9 self-start rounded-full border px-4 text-[14px] text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground disabled:opacity-70"
        >
          {findingMore ? t('chatTopics.findingMore') : shown.length === 0 ? t('chatTopics.findTopics') : t('chatTopics.findMore')}
        </button>
      )}
    </div>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Headline } from '@/components/headline';
import { PlainMeta } from '@/components/lane';
import { StoryImage } from '@/components/phone/ui';
import { useApi } from '@/components/session';
import { useContinue } from '@/components/onboarding/continue';
import type { Story } from '@/lib/news';
import { useOnboardingApi, type OnboardingGroup } from '@/lib/onboarding';
import { t } from '@/lib/onboarding-copy';
import { usePhone } from '@/lib/use-phone';

/** How often the follow news is asked again while a group is still loading. */
const POLL_MS = 2000;
const NOTE_MS = 3000;

/**
 * A page with a question and its news under it, as the world page shows them, on every screen size.
 * The bottom clears the floating Continue.
 */
export function StepColumns({ question, news }: { question: ReactNode; news?: ReactNode }) {
  return (
    <div className="flex flex-col gap-10 pb-28 max-md:gap-6">
      <div className="flex max-w-[520px] flex-col gap-[18px]">{question}</div>
      <div className="min-w-0">{news}</div>
    </div>
  );
}

/** A tap on a preview headline: a short note that the news is for later, never a link out of onboarding. */
function useReadLater(): [() => void, ReactNode] {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!shown) return undefined;
    const timer = setTimeout(() => setShown(0), NOTE_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  const press = useCallback(() => setShown(Date.now()), []);
  const note = (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-28 z-30 flex justify-center px-5">
      {shown > 0 && (
        <p className="rounded-full border bg-card px-4 py-2 text-[14px] font-medium shadow-[0_8px_24px_rgb(0_0_0/0.15)] transition-[opacity,translate] duration-200 starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none">
          {t('onboarding.v2.news.readLater')}
        </p>
      )}
    </div>
  );
  return [press, note];
}

/** One headline of a preview: where it came from, the headline, and the publisher's image beside it. Nothing opens. */
function PreviewRow({ report, image, onPress }: { report: Parameters<typeof Headline>[0]['report'] & { publishedAt: string; image?: string }; image?: boolean; onPress: () => void }) {
  const phone = usePhone();
  return (
    <article className="flex items-start gap-4 border-b py-3.5 last:border-b-0">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <PlainMeta report={report} />
        <Headline report={report} size={phone ? 'phone-row' : 'card'} preview onPreviewPress={onPress} />
      </div>
      {image && <StoryImage src={report.image} className="h-[68px] w-[96px] shrink-0 rounded-[8px] max-md:size-[72px] max-md:rounded-[14px]" />}
    </article>
  );
}

const Skeleton = () => (
  <div aria-hidden className="flex flex-col">
    {[0, 1, 2, 3].map((i) => (
      <div key={i} className="flex flex-col gap-2 border-b py-3.5">
        <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
        <div className="h-4 w-11/12 animate-pulse rounded bg-muted" />
      </div>
    ))}
  </div>
);

/**
 * The World list's first page for the world (`GLOBAL`) or one country (alpha-3), as a preview.
 * `onSettled` runs once it has answered, with stories, none or an error, so a reader is never stuck.
 */
export function TopNews({ scope, lead, onSettled }: { scope: string; lead: ReactNode; onSettled: () => void }) {
  const get = useApi();
  const [stories, setStories] = useState<Story[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [readLater, note] = useReadLater();
  const settled = useRef(onSettled);
  useEffect(() => {
    settled.current = onSettled;
  });

  useEffect(() => {
    let live = true;
    setStories(null);
    setFailed(false);
    get<{ stories: Story[] }>(`/api/top/?c=${encodeURIComponent(scope)}`).then(
      (page) => live && setStories(page.stories),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [get, scope, attempt]);
  const answered = stories !== null || failed;
  useEffect(() => {
    if (answered) settled.current();
  }, [answered]);

  return (
    <section aria-busy={!answered} className="flex flex-col gap-2">
      {lead}
      {failed ? (
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="self-start py-3 text-[15px] font-medium text-accent-foreground underline-offset-[3px] hover:underline">
          {t('auth.tryAgain')}
        </button>
      ) : stories === null ? (
        <Skeleton />
      ) : (
        <div className="flex flex-col">
          {stories.map((s) => (
            <PreviewRow key={s.id} report={s} image onPress={readLater} />
          ))}
        </div>
      )}
      {note}
    </section>
  );
}

/** The onboarding news groups, asked again every 2 seconds while any is loading or the ask failed. */
export function useOnboardingNews(): { groups: OnboardingGroup[] | null; reload: () => void } {
  const api = useOnboardingApi();
  const [groups, setGroups] = useState<OnboardingGroup[] | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api.news().then(
        (r) => {
          if (!live) return;
          setGroups(r.groups);
          if (r.groups.some((g) => g.status === 'loading')) timer = setTimeout(load, POLL_MS);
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
  }, [api, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { groups, reload };
}

/** The group a follow or fact page shows: the one its slot holds, else the nth of its kind by age. */
export function pageGroup(groups: readonly OnboardingGroup[], kind: OnboardingGroup['kind'], nth: 1 | 2 = 1, id?: string): OnboardingGroup | undefined {
  const ofKind = groups.filter((g) => g.kind === kind);
  if (kind === 'world' || kind === 'country') return ofKind[0];
  const held = id ? ofKind.find((g) => (g.kind === 'follow' ? g.storyId === id : g.factId === id || g.key === `fact:${id}`)) : undefined;
  return held ?? [...ofKind].sort((a, b) => a.createdAt - b.createdAt)[nth - 1];
}

/** A group has answered: cards on screen, or an empty or failed group, so a reader with no news is never stuck. */
export const groupSettled = (group: OnboardingGroup | undefined) =>
  group != null && (group.cards.length > 0 || group.status === 'empty' || group.status === 'error' || group.status === 'offline');

/** One follow's (or fact's) news group as a preview, under a small heading and the moment line. */
export function GroupNews({ group, kind, moment }: { group: OnboardingGroup | undefined; kind: 'follow' | 'fact'; moment?: string }) {
  const [readLater, note] = useReadLater();
  const cards = group?.cards ?? [];
  const status = group?.status ?? 'loading';
  return (
    <section aria-busy={status === 'loading'} className="flex flex-col gap-2">
      {moment && <p className="text-[17px] font-semibold">{moment}</p>}
      <h2 className="text-[17px] font-semibold">{t('onboarding.v2.news.heading')}</h2>
      {cards.length === 0 && status === 'loading' ? (
        <div role="progressbar" aria-label={t('onboarding.v2.news.fetching')} className="flex flex-col items-center gap-3 py-16">
          {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server */}
          <img src="/mark.png" alt="" width={64} height={64} className="size-16 animate-pulse rounded-[16px] motion-reduce:animate-none" />
          <p className="text-[15px] font-semibold text-muted-foreground">{t('onboarding.v2.news.fetching')}</p>
        </div>
      ) : cards.length === 0 ? (
        <p className="py-16 text-center text-[17px] text-muted-foreground">{t(kind === 'follow' ? 'onboarding.v2.news.watchingStory' : 'onboarding.v2.news.watchingNews')}</p>
      ) : (
        <>
          <div className="flex flex-col">
            {cards.map((c) => (
              <PreviewRow key={c.key} report={c} onPress={readLater} />
            ))}
          </div>
          {status !== 'loading' && <p className="pt-5 text-center text-[14px] text-muted-foreground">{t('onboarding.v2.news.moreInFeed')}</p>}
        </>
      )}
      {note}
    </section>
  );
}

/** The first page: a few of the world's headlines, so the reader sees how their news will look. */
export function WorldStep({ onDone }: { onDone: () => void }) {
  const [settled, setSettled] = useState(false);
  useContinue(settled ? { onPress: onDone } : null);
  return (
    <div className="pb-28">
      <TopNews
        scope="GLOBAL"
        onSettled={() => setSettled(true)}
        lead={
          <div className="flex flex-col gap-1.5 pb-2">
            <p className="text-[14px] text-muted-foreground">{t('onboarding.v2.news.worldIntro')}</p>
            <h1 className="text-[26px] leading-[1.4] font-bold tracking-[-0.02em] text-balance">{t('onboarding.v2.news.world', { place: t('onboarding.v2.news.aroundWorld') })}</h1>
          </div>
        }
      />
    </div>
  );
}

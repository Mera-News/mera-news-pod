'use client';

import { useCallback, useEffect, useState } from 'react';
import { Lane } from '@/components/lane';
import { useApi } from '@/components/session';
import { useContinue } from '@/components/onboarding/continue';
import { GroupNews, groupSettled, pageGroup, useOnboardingNews } from '@/components/onboarding/news-pane';
import type { FeedPage } from '@/lib/feed';
import type { StepProps } from '@/lib/onboarding';
import { t } from '@/lib/onboarding-copy';

const POLL_MS = 2000;
/** The lane is asked again while it is empty or still being read, for about three minutes; the onboarding group's line covers the rest. */
const MAX_TRIES = 90;
const NOTE_MS = 3000;

/**
 * The page after a fact: its Feed lane as a preview (no link out, no detail). Until the lane has a story
 * it shows the fact's onboarding news group, whose empty line says Mera keeps watching. Continue shows
 * once a story is on screen or that line shows.
 */
export function FactNews({ state, nth = 1, onDone }: StepProps) {
  const get = useApi();
  const { groups } = useOnboardingNews();
  const held = state.slots[nth === 2 ? 'fact2' : 'fact1'];
  const group = groups ? pageGroup(groups, 'fact', nth, held) : undefined;
  const factId = held ?? group?.factId;
  const [page, setPage] = useState<FeedPage | null>(null);
  const [note, setNote] = useState(0);

  const quiet = group != null && group.cards.length === 0 && groupSettled(group);
  const stories = page?.stories ?? [];
  // Keep asking while Mera is still reading, so verdicts land on the cards one by one.
  const reading = stories.some((s) => !s.verdict);
  useEffect(() => {
    if (!factId || (stories.length > 0 && !reading) || quiet) return undefined;
    let live = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      get<FeedPage>(`/api/feed/?fact=${encodeURIComponent(factId)}&limit=30`).then(
        (p) => {
          if (!live) return;
          setPage(p);
          if ((p.stories.length === 0 || p.stories.some((s) => !s.verdict)) && ++tries < MAX_TRIES) timer = setTimeout(load, POLL_MS);
        },
        () => {
          if (live && ++tries < MAX_TRIES) timer = setTimeout(load, POLL_MS);
        },
      );
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [get, factId, stories.length, reading, quiet]);

  useContinue(stories.length > 0 || groupSettled(group) ? { onPress: onDone } : null);

  useEffect(() => {
    if (!note) return undefined;
    const timer = setTimeout(() => setNote(0), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);
  const readLater = useCallback(() => setNote(Date.now()), []);
  const moment = t(nth === 2 ? 'onboarding.v2.moments.secondFact' : 'onboarding.v2.moments.firstFact');

  if (!page || stories.length === 0 || !factId) return <div className="pb-28"><GroupNews kind="fact" group={group} moment={moment} /></div>;

  const fact = page.summary.facts.find((f) => f.id === factId);
  return (
    <section className="flex flex-col gap-2 pb-28">
      <p className="text-[17px] font-semibold">{moment}</p>
      <h2 className="text-[17px] font-semibold">{t('onboarding.v2.news.heading')}</h2>
      {reading && <ReadingLine done={(fact?.picked ?? 0) + (fact?.leftOut ?? 0)} total={fact?.matched ?? stories.length} />}
      <Lane
        lane={{
          fact: { id: factId, statement: fact?.statement ?? group?.subject ?? '' },
          counts: fact ?? null,
          summary: page.summary,
          run: page.run,
          stories,
          cursors: [],
          next: null,
          state: 'end',
          error: null,
        }}
        stories={stories}
        show="all"
        searching={false}
        names={new Map()}
        onNearEnd={() => {}}
        onRetry={() => {}}
        preview
        onPreviewPress={readLater}
      />
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-28 z-30 flex justify-center px-5">
        {note > 0 && (
          <p className="rounded-full border bg-card px-4 py-2 text-[14px] font-medium shadow-[0_8px_24px_rgb(0_0_0/0.15)] transition-[opacity,translate] duration-200 starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none">
            {t('onboarding.v2.news.readLater')}
          </p>
        )}
      </div>
    </section>
  );
}

/** Under the title while Mera reads: the app's "Reading 3 of 20 for you", with a moving bar. */
function ReadingLine({ done, total }: { done: number; total: number }) {
  return (
    <div role="progressbar" aria-label={t('feed.processing.readingProgress', { done, total })} className="flex flex-col gap-1.5">
      <p className="text-[14px] text-muted-foreground">{t('feed.processing.readingProgress', { done, total })}</p>
      <div className="h-1 w-full max-w-[320px] overflow-hidden rounded-full bg-muted">
        <div className="h-full w-1/3 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
      </div>
    </div>
  );
}

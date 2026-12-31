'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Footer } from '@/components/news-server/setup-parts';
import { PaneHeader, usePane } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { IconButton } from '@/components/ui/icon-button';
import { useAddress } from '@/lib/address';
import { getGuide } from '@/lib/guides/chapters';
import { markCompleted } from '@/lib/guides/menu';
import type { Guide } from '@/lib/guides/types';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Slide } from './slide';

/** A reader stuck on an exercise gets "Continue anyway" after this long. */
const UNGATE_AFTER_MS = 6000;

export interface GuidePlayerProps {
  id: string;
}

export function GuidePlayer({ id }: GuidePlayerProps): ReactNode {
  const guide = getGuide(id);
  if (guide) return <Player key={guide.id} guide={guide} />;
  return (
    <>
      <PaneHeader title={t('tutorials.entryRow')} />
      <Empty icon="school" title={t('tutorials.empty')} />
    </>
  );
}

function Player({ guide }: { guide: Guide }) {
  const { go } = useAddress();
  const { scroller } = usePane();
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState(false);
  const [late, setLate] = useState(false);
  const slide = guide.slides[index]!;
  const total = guide.slides.length;
  const last = index === total - 1;
  const shut = !!slide.interaction && !slide.optional && !done;

  useEffect(() => {
    if (!shut) return;
    const timer = setTimeout(() => setLate(true), UNGATE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [shut, index]);

  const turn = (to: number) => {
    setIndex(to);
    setDone(false);
    setLate(false);
    void scroller.current?.scrollTo(0, 0);
  };
  const close = () => go({ guide: null });
  // Skip counts as read, or the menu would ask for it for ever.
  const finish = () => {
    markCompleted(guide.id);
    close();
  };

  return (
    <>
      {/* The card is not in the address, so an update waits until the guide is closed or done. */}
      {index > 0 && <span hidden data-hold-reload />}
      <PaneHeader
        title={t(`tutorials.chapters.${guide.id}.title`)}
        end={
          <>
            <Button variant="text" size="sm" onClick={finish}>
              {t('tutorials.skip')}
            </Button>
            <IconButton icon="close" label={t('tutorials.close')} onClick={close} />
          </>
        }
      />
      <div className="flex w-full max-w-[680px] flex-1 flex-col gap-4 px-4 md:px-5">
        <div role="progressbar" aria-label={t('tutorials.slideProgress', { current: index + 1, total })} aria-valuemin={1} aria-valuemax={total} aria-valuenow={index + 1} className="flex gap-1">
          {guide.slides.map((s, i) => (
            <span key={s.id} className={cn('h-[3px] flex-1 rounded-full', i <= index ? 'bg-ink' : 'bg-line')} />
          ))}
        </div>
        <div aria-live="polite">
          {/* Mounted anew for each card: an exercise starts over. */}
          <Slide key={slide.id} guide={guide} slide={slide} onDone={() => setDone(true)} />
        </div>
        <Footer
          start={
            <Button variant="outline" disabled={index === 0} onClick={() => turn(index - 1)}>
              {t('tutorials.back')}
            </Button>
          }
        >
          <Button focusableWhenDisabled disabled={shut && !late} onClick={() => (last ? finish() : turn(index + 1))} className="min-w-40 data-disabled:cursor-default data-disabled:opacity-45">
            {t(last ? 'tutorials.done' : shut && late ? 'tutorials.continueAnyway' : 'tutorials.next')}
          </Button>
        </Footer>
      </div>
    </>
  );
}

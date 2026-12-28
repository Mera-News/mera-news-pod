'use client';

import { ChevronLeft } from 'lucide-react';
import { t } from '@/lib/onboarding-copy';

const APPEAR = 'transition-[opacity,translate] duration-400 ease-out starting:translate-y-1.5 starting:opacity-0 motion-reduce:transition-none';

/** A page of one message: the mark, one centred line and a button (followIntro, factsIntro, the recap). No dots. */
export function MessageStep({ line, button, onNext, onBack }: { line: string; button: string; onNext: () => void; onBack?: () => void }) {
  return (
    <div className="mx-auto flex min-h-[min(640px,calc(100dvh-120px))] w-full max-w-[520px] flex-col">
      <div className="min-h-12">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={t('onboarding.v2.top.back')}
            className="-ml-3 flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ChevronLeft aria-hidden className="size-6" />
          </button>
        )}
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-7 py-8">
        {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server */}
        <img src="/mark.png" alt="" width={96} height={96} className={`size-24 rounded-[24px] ${APPEAR}`} />
        <p className={`text-center text-[24px] leading-[1.5] font-semibold tracking-[-0.015em] text-balance delay-150 ${APPEAR}`}>{line}</p>
      </div>
      <button
        type="button"
        onClick={onNext}
        className="h-[52px] w-full rounded-full bg-foreground text-[17px] font-semibold text-background transition-opacity hover:opacity-90"
      >
        {button}
      </button>
    </div>
  );
}

/** The message before the follow pages or the fact pages. */
export function IntroStep({ which, onNext, onBack }: { which: 'followIntro' | 'factsIntro'; onNext: () => void; onBack?: () => void }) {
  return <MessageStep line={t(`onboarding.v2.${which}.line`)} button={t(`onboarding.v2.${which}.continue`)} onNext={onNext} onBack={onBack} />;
}

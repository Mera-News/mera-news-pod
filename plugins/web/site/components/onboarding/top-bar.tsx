'use client';

import { ChevronLeft } from 'lucide-react';
import { t } from '@/lib/onboarding-copy';
import { cn } from '@/lib/utils';

/** The bar over every page with dots: Back, the step dots and, where a page may be skipped, a faint Skip. */
export function OnboardingTopBar({ page, total = 7, onBack, onSkip }: { page: number; total?: number; onBack: () => void; onSkip?: () => void }) {
  return (
    <div className="flex min-h-12 items-center gap-2">
      <button
        type="button"
        onClick={onBack}
        aria-label={t('onboarding.v2.top.back')}
        className="-ml-3 flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <ChevronLeft aria-hidden className="size-6" />
      </button>
      <div role="img" aria-label={t('onboarding.v2.top.step', { current: page, total })} className="flex items-center gap-1.5 py-3">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={cn(
              'h-1.5 rounded-full transition-[width,background-color] duration-200 motion-reduce:transition-none',
              i + 1 === page ? 'w-[18px] bg-foreground' : i + 1 < page ? 'w-1.5 bg-muted-foreground/60' : 'w-1.5 bg-border',
            )}
          />
        ))}
      </div>
      <div className="flex-1" />
      {onSkip && (
        <button type="button" onClick={onSkip} className="h-11 rounded-full px-3 text-[14px] text-muted-foreground transition-colors hover:text-foreground">
          {t('onboarding.v2.top.skip')}
        </button>
      )}
    </div>
  );
}

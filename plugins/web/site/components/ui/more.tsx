'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Spinner } from '@/components/motion/hex-ring';
import { usePane } from '@/components/shell/panes';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Button } from './button';

/** At the end of a list inside a pane: asks for more when it comes near, "Retry" when that failed. */
export interface MoreProps {
  loading: boolean;
  failed: boolean;
  onMore: () => void;
  className?: string;
}
export function More({ loading, failed, onMore, className }: MoreProps): ReactNode {
  const end = useRef<HTMLDivElement>(null);
  const ask = useRef(onMore);
  ask.current = onMore;
  const { scroller } = usePane();
  useEffect(() => {
    if (loading || failed || !end.current) return;
    // Watching anew after each load: a list still shorter than its pane asks again.
    const seen = new IntersectionObserver(([e]) => e?.isIntersecting && ask.current(), { root: scroller.current, rootMargin: '400px' });
    seen.observe(end.current);
    return () => seen.disconnect();
  }, [loading, failed, scroller]);
  return (
    <div ref={end} className={cn('flex min-h-12 items-center justify-center', className)}>
      {failed ? (
        <Button variant="outline" size="sm" onClick={onMore}>
          {t('common.retry')}
        </Button>
      ) : (
        loading && <Spinner label={t('common.loading')} />
      )}
    </div>
  );
}

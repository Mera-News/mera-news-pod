'use client';

import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { Icon } from '@/components/ui/icon';
import type { ApiError } from '@/lib/api';
import { countryName, flag } from '@/lib/format';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export function Failed({ error, onRetry }: { error: ApiError; onRetry(): void }) {
  return (
    <Empty
      scene="failed"
      title={t('errors.somethingWentWrong')}
      body={`${error.message} ${error.next}`}
      action={
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      }
    />
  );
}

export const countryLabel = (alpha3: string) => (alpha3 === 'GLOBAL' ? t('articleDetail.sourceCountryGlobal') : countryName(alpha3));

export function Flag({ alpha3, className }: { alpha3: string | null; className?: string }) {
  const emoji = alpha3 ? flag(alpha3) : '';
  return emoji ? (
    <span aria-hidden className={cn('shrink-0', className)}>
      {emoji}
    </span>
  ) : (
    <Icon name="public" size={16} className="shrink-0 text-ink-3" />
  );
}

/** A thin bar, `share` of its width. */
export function Bar({ share, strong = true }: { share: number; strong?: boolean }) {
  return (
    <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-line">
      <span className={cn('block h-full rounded-full bg-mark', !strong && 'opacity-55')} style={{ width: `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%` }} />
    </span>
  );
}

/** A row or card that is one button. */
export const TILE = 'flex flex-col w-full cursor-pointer rounded-card border border-line bg-surface p-3.5 text-start hover:border-ink-3 active:opacity-85';

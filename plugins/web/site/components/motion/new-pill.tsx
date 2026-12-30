'use client';

import { useState, type ReactNode } from 'react';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface NewPillProps {
  count: number;
  onClick: () => void;
  className?: string;
}
/** New stories held back. */
export function NewPill({ count, onClick, className }: NewPillProps): ReactNode {
  // The words stay where they are and only the number rolls.
  const [before, ...after] = t('feed.newStoriesPill', { count }).split(String(count));
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t('feed.newStoriesPillA11y', { count })}
      className={cn('m mm-pill inline-flex h-9 cursor-pointer items-center gap-[7px] rounded-full bg-ink ps-3 pe-4 text-body font-semibold text-on-accent hover:opacity-92 active:opacity-85', className)}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" className="mm-draw" aria-hidden focusable="false">
        <path className="mm-pill-a mm-s" strokeWidth="1.8" d="M8 13V3.4M3.8 7.4L8 3.2l4.2 4.2" />
      </svg>
      <span>
        {before}
        <RollCount value={String(count)} />
        {after.join(String(count))}
      </span>
    </button>
  );
}

export interface RollCountProps {
  value: string;
  className?: string;
}
/** A number that rolls when it changes while watched. */
export function RollCount({ value, className }: RollCountProps): ReactNode {
  const [seen, setSeen] = useState<{ value: string; from: string | null }>({ value, from: null });
  if (seen.value !== value) setSeen({ value, from: seen.value });
  return (
    <span className={cn('m mm-roll', className)}>
      <span key={seen.value} className={seen.from === null ? undefined : 'mm-roll-go'}>
        {seen.from !== null && <b aria-hidden>{seen.from}</b>}
        <b>{seen.value}</b>
      </span>
    </span>
  );
}

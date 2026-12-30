'use client';

import { useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useRuns } from './use-runs';

export interface WorkBarProps {
  on: boolean;
  className?: string;
}
/** A blue segment along the lower edge of its card, which must be `relative`. Takes no room. */
export function WorkBar({ on, className }: WorkBarProps): ReactNode {
  const ref = useRef<HTMLSpanElement>(null);
  useRuns(ref);
  if (!on) return null;
  return (
    <span ref={ref} aria-hidden dir="ltr" className={cn('m pointer-events-none absolute inset-x-3.5 bottom-0 h-0.5 overflow-hidden rounded-full', className)}>
      <span className="mm-bar block h-full w-[35%] bg-work" />
    </span>
  );
}

'use client';

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface TrackFillProps {
  index: number;
  count: number;
  className?: string;
}
/** The pill switch's filled part. It comes before the buttons, in a `relative` track of equal columns. */
export function TrackFill({ index, count, className }: TrackFillProps): ReactNode {
  if (index < 0 || count < 1) return null;
  return <span aria-hidden className={cn('m mm-fill', className)} style={{ width: `${100 / count}%`, transform: `translateX(calc(${index * 100}% * var(--dir)))` }} />;
}

export interface SwitchKnobProps {
  on: boolean;
  className?: string;
}
export function SwitchKnob({ on, className }: SwitchKnobProps): ReactNode {
  return <span aria-hidden className={cn('m mm-knob', className)} style={{ transform: on ? 'translateX(calc(18px * var(--dir)))' : 'none' }} />;
}

export interface ChipInProps {
  children: ReactNode;
  className?: string;
}
/** A chip added to a row already on screen grows in; a row's first chips just stand. */
export function ChipIn({ children, className }: ChipInProps): ReactNode {
  const ref = useRef<HTMLSpanElement>(null);
  // All layout effects of a commit run before any effect, so only a later chip finds the row marked.
  useLayoutEffect(() => {
    if (ref.current?.parentElement?.dataset.settled) ref.current.classList.add('mm-chip-new');
  }, []);
  useEffect(() => {
    const row = ref.current?.parentElement;
    if (row) row.dataset.settled = '1';
  }, []);
  return (
    <span ref={ref} className={cn('m flex shrink-0', className)}>
      {children}
    </span>
  );
}

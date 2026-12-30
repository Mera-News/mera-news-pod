'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A load under 300 ms shows nothing. */
function useLate() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return late;
}

export interface CardSkeletonProps {
  className?: string;
}
export function CardSkeleton({ className }: CardSkeletonProps): ReactNode {
  if (!useLate()) return null;
  return (
    <div aria-hidden className={cn('rounded-card border border-line bg-surface p-4', className)}>
      <div className="h-48 rounded-chip bg-line" />
      <div className="mt-4 h-4 w-1/3 rounded bg-line" />
      <div className="mt-3 h-5 rounded bg-line" />
      <div className="mt-2 h-5 w-2/3 rounded bg-line" />
    </div>
  );
}

export interface RowSkeletonProps {
  count: number;
  className?: string;
}
export function RowSkeleton({ count, className }: RowSkeletonProps): ReactNode {
  if (!useLate()) return null;
  return (
    <div aria-hidden className={cn('flex flex-col', className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex min-h-12 flex-col justify-center gap-2 px-4 py-3">
          <div className="h-4 w-3/4 rounded bg-line" />
          <div className="h-3 w-2/5 rounded bg-line" />
        </div>
      ))}
    </div>
  );
}

export interface LineSkeletonProps {
  className?: string;
}
export function LineSkeleton({ className }: LineSkeletonProps): ReactNode {
  if (!useLate()) return null;
  return <div aria-hidden className={cn('h-4 w-2/3 rounded bg-line', className)} />;
}

'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A screen's title, focused when the screen comes so a screen reader says where it is. */
export function Title({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <h1 ref={ref} tabIndex={-1} className={cn('text-article text-balance outline-none', className)}>
      {children}
    </h1>
  );
}

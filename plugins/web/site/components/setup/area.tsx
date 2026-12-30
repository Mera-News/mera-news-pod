'use client';

import { useEffect, type ReactNode } from 'react';
import { SetupLight } from '@/components/motion/setup';
import { dialogOpened, useArea, type Area } from '@/lib/setup';
import { cn } from '@/lib/utils';

/**
 * Marks a part of a page for setup. Outside setup it draws its children and nothing else. Put it inside the
 * pane's scroller, never round it, so a dimmed list still scrolls. `className` lays out setup's own box.
 */
export function SetupArea({ name, className, children }: { name: Area; className?: string; children: ReactNode }) {
  const level = useArea(name);
  useEffect(() => (name === 'dialog' ? dialogOpened() : undefined), [name]);
  if (level === null) return children;
  // One tree for all three levels, so a field keeps its text and focus when the light moves on.
  return (
    <div inert={level === 'off'} className={cn(level === 'off' && 'opacity-40', className)}>
      <SetupLight tone="next" on={level === 'next'}>
        {children}
      </SetupLight>
    </div>
  );
}

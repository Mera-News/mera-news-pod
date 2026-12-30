'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useCalm } from './use-runs';

export interface PaneInProps {
  open: boolean;
  children: ReactNode;
  className?: string;
}
/** Keep it mounted and flip `open`: it comes in when `open` turns true and fades when it turns false. */
export function PaneIn({ open, children, className }: PaneInProps): ReactNode {
  const calm = useCalm();
  const [state, setState] = useState({ open, moved: false, gone: !open });
  if (state.open !== open) setState({ open, moved: true, gone: false });
  // What is leaving stays as it was while it fades.
  const kept = useRef(children);
  if (open) kept.current = children;
  useEffect(() => {
    if (open || state.gone) return;
    const timer = setTimeout(() => setState((s) => ({ ...s, gone: true })), calm ? 0 : 120);
    return () => clearTimeout(timer);
  }, [open, state.gone, calm]);
  if (!open && state.gone) return null;
  return (
    <div inert={!open} className={cn('m flex min-h-0 min-w-0 flex-col', state.moved && (open ? 'mm-pane-in' : 'mm-pane-out'), className)}>
      {open ? children : kept.current}
    </div>
  );
}

export interface LandProps {
  children: ReactNode;
  className?: string;
}
/** An answer or card that has just arrived; wrap only what is new. */
export function Land({ children, className }: LandProps): ReactNode {
  return <div className={cn('m mm-land', className)}>{children}</div>;
}

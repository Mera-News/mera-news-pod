'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useRuns } from './use-runs';

const EDGE = 'M512 190 L728 314 V710 L512 834 L296 710 V314 Z';
const STROKE = { 16: 76, 24: 58, 40: 44 };

export interface HexRingProps {
  size: 16 | 24 | 40;
  label: string;
  className?: string;
}
/** The site's spinner: one lit edge goes round the frame. An empty label makes it decoration. */
export function HexRing({ size, label, className }: HexRingProps): ReactNode {
  const ref = useRef<SVGSVGElement>(null);
  useRuns(ref);
  return (
    <svg ref={ref} width={size} height={size} viewBox="146 146 732 732" className={cn('m mm-draw', className)} role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : true} focusable="false">
      <g className="mm-s" strokeWidth={STROKE[size]}>
        <path opacity=".2" d={EDGE} />
        <path className="mm-hr-s" pathLength="100" d={EDGE} />
      </g>
    </svg>
  );
}

/** A HexRing that shows after 300 ms. */
export interface SpinnerProps {
  label: string;
  className?: string;
}
export function Spinner({ label, className }: SpinnerProps): ReactNode {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return (
    // In the tree from the start, so a screen reader hears what arrives in it. Still, the words show.
    <span role="status" className={cn('inline-flex min-h-6 min-w-6 items-center justify-center gap-2 text-small text-ink-2', className)}>
      {waited && (
        <>
          <HexRing size={24} label="" />
          <span className="mm-words">{label}</span>
        </>
      )}
    </span>
  );
}

'use client';

import { useRef, type ReactNode } from 'react';
import { useRuns } from '@/components/motion/use-runs';
import { cn } from '@/lib/utils';

export type FeedState = 'fetched' | 'fetching' | 'waiting' | 'failed';

const box = { x: 1, y: 1, width: 18, height: 13, rx: 2.6 };

const SHAPES: Record<FeedState, ReactNode> = {
  fetched: <rect {...box} style={{ fill: 'var(--ink-2)' }} />,
  fetching: (
    <>
      <rect className="mm-s" {...box} strokeWidth="1.5" opacity=".35" />
      <rect className="mm-s mm-fd-r" pathLength="100" {...box} strokeWidth="2" style={{ color: 'var(--work)' }} />
    </>
  ),
  waiting: <rect className="mm-s" {...box} strokeWidth="1.5" style={{ color: 'var(--ink-3)' }} />,
  failed: (
    <g style={{ color: 'var(--warning)' }}>
      <rect className="mm-s" pathLength="100" {...box} strokeWidth="1.7" strokeDasharray="74 26" strokeDashoffset="-6" />
      <circle className="mm-f" cx="10" cy="7.5" r="1.9" />
    </g>
  ),
};

export interface FeedDotProps {
  state: FeedState;
  className?: string;
}
export function FeedDot({ state, className }: FeedDotProps): ReactNode {
  const ref = useRef<SVGSVGElement>(null);
  useRuns(ref);
  return (
    <svg ref={ref} width="20" height="15" viewBox="0 0 20 15" className={cn('m mm-draw', className)} aria-hidden focusable="false">
      {SHAPES[state]}
    </svg>
  );
}

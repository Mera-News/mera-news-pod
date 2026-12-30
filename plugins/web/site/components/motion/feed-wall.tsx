'use client';

import { memo, useRef, useState, type ReactNode } from 'react';
import type { FeedState } from '@/components/glyphs/feed-dot';
import { cn } from '@/lib/utils';
import { useRuns } from './use-runs';

/** Above this many, one card stands for several publications. */
const MOST = 240;
const WORST: FeedState[] = ['failed', 'fetching', 'waiting', 'fetched'];
const box = { width: 32, height: 23.5, rx: 4 };

const Card = memo(function Card({ state }: { state: FeedState }) {
  // It moves when its publication changes, not when the wall is first drawn.
  const [seen, setSeen] = useState({ state, changed: false });
  if (seen.state !== state) setSeen({ state, changed: true });
  return (
    <svg key={state} width="32" height="24" viewBox="0 0 32 23.5" className={cn('mm-draw', seen.changed && 'mm-play')} focusable="false">
      {state !== 'failed' && state !== 'fetched' && <rect className="mm-fw-o" {...box} />}
      {state === 'fetching' && <rect className="mm-fw-r" pathLength="100" {...box} />}
      {state === 'fetched' && <rect className="mm-fw-f" {...box} />}
      {state === 'failed' && (
        <>
          <rect className="mm-fw-x" pathLength="100" {...box} />
          <circle className="mm-warn" cx="16" cy="11.75" r="2.6" />
        </>
      )}
    </svg>
  );
});

export interface FeedWallProps {
  feeds: { id: string; state: FeedState }[];
  className?: string;
}
/** One card per publication; the line beside it gives the real numbers. */
export function FeedWall({ feeds, className }: FeedWallProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  useRuns(ref);
  const per = Math.ceil(feeds.length / MOST) || 1;
  const cards = Array.from({ length: Math.ceil(feeds.length / per) }, (_, i) => {
    const group = feeds.slice(i * per, (i + 1) * per);
    return { id: group[0]!.id, state: WORST.find((s) => group.some((f) => f.state === s))! };
  });
  return (
    <div ref={ref} aria-hidden className={cn('m flex w-full flex-wrap justify-center gap-1.5', className)}>
      {cards.map((c) => (
        <Card key={c.id} state={c.state} />
      ))}
    </div>
  );
}

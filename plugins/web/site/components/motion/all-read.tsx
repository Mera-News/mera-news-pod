'use client';

import { useRef, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useRuns } from './use-runs';

export interface AllReadProps {
  play: boolean;
  className?: string;
}
/** The light folds down; every card it passed is read. Off screen it waits to be seen. */
export function AllRead({ play, className }: AllReadProps): ReactNode {
  const ref = useRef<SVGSVGElement>(null);
  useRuns(ref);
  return (
    <svg ref={ref} width="84" height="84" viewBox="146 146 732 732" className={cn('m mm-draw mm-ar', play && 'mm-play', className)} aria-hidden focusable="false">
      <g clipPath="url(#mm-in)">
        <use href="#mm-cards" className="mm-ghost" />
        <g className="mm-ar-c mm-f" opacity=".24">
          {/* In the order the light passes: column by column. */}
          {[320, 490, 660].map((x, col) =>
            [330, 465, 600].map((y, row) => <rect key={`${x}-${y}`} x={x} y={y} width="150" height="110" rx="14" style={{ '--i': col * 3 + row } as CSSProperties} />),
          )}
        </g>
        <use href="#mm-cone" className="mm-beam" />
      </g>
      <circle className="mm-pt" cx="512" cy="776" r="20" />
      <use href="#mm-hex" className="mm-s" strokeWidth="24" />
    </svg>
  );
}

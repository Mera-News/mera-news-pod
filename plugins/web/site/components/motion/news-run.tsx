'use client';

import { useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useRuns } from './use-runs';

/** Widths of the two title bars of a blank headline, repeated every 8 rows. */
const WIDTHS: [number, number][] = [[93, 76], [96, 50], [88, 98], [98, 84], [97, 25], [72, 72], [96, 38], [90, 64]];
/** A row is 92px, so 8 rows are one seamless turn of the strip. */
const ROW = 92;

export interface NewsRunProps {
  landed: boolean;
  rows?: number;
  children: ReactNode;
  className?: string;
}
/** Blank headlines run past; when `landed` turns true the real ones ride in. Landed at first mount, they just stand. */
export function NewsRun({ landed, rows = 3, children, className }: NewsRunProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  useRuns(ref);
  const [waited] = useState(!landed);
  const [settled, setSettled] = useState(false);
  const running = !landed || (waited && !settled);
  return (
    <div ref={ref} className={cn('m relative overflow-hidden', className)} style={landed ? undefined : { height: rows * ROW }}>
      {running && (
        <div aria-hidden className="mm-nr-drift pointer-events-none absolute inset-x-0 top-0">
          <div>
            {Array.from({ length: 16 + rows }, (_, i) => {
              const [a, b] = WIDTHS[i % WIDTHS.length]!;
              return (
                <div key={i} style={{ height: ROW }}>
                  <div className="mt-2 h-[7px] w-[58px] rounded-[3px] bg-line" />
                  <div className="mt-3 h-3 rounded bg-raised in-data-[theme=light]:bg-line" style={{ width: `${a}%` }} />
                  <div className="mt-[9px] h-3 rounded bg-raised in-data-[theme=light]:bg-line" style={{ width: `${b}%` }} />
                </div>
              );
            })}
          </div>
        </div>
      )}
      {landed && (
        <div className={cn('relative', waited && 'mm-nr-land', running && 'bg-[var(--ground,var(--base))]')} onAnimationEnd={(e) => e.target === e.currentTarget && setSettled(true)}>
          {children}
        </div>
      )}
    </div>
  );
}

'use client';

import { useRef, type ReactNode } from 'react';
import { useRuns } from '@/components/motion/use-runs';
import { cn } from '@/lib/utils';

export type StateGlyphKind = 'list' | 'tray' | 'sheet' | 'pen';

/** The app's glyphs on its 16 unit grid; `w` is the stroke, thinner when drawn large. */
const SHAPES: Record<StateGlyphKind, (w: number) => ReactNode> = {
  list: (w) => (
    <>
      <g className="mm-f">
        {[3, 8, 13].map((y) => (
          <circle key={y} cx="2.6" cy={y} r={w > 1.2 ? 1.2 : 0.95} />
        ))}
      </g>
      <g className="mm-s mm-sg-l" strokeWidth={w}>
        <path pathLength="1" d="M6.6 3H13.6" />
        <path pathLength="1" d="M6.6 8H11.2" />
        <path pathLength="1" d="M6.6 13H12.6" />
      </g>
    </>
  ),
  tray: (w) => (
    <>
      <path className="mm-s" strokeWidth={w} d="M2.25 9.75V12a2 2 0 0 0 2 2h7.5a2 2 0 0 0 2-2V9.75" />
      <g className="mm-s mm-sg-t" strokeWidth={w}>
        <path d="M5 6.2H11" />
        <path d="M6 6.2H10" />
        <path d="M5 6.2H11" />
        <path d="M6 6.2H10" />
      </g>
    </>
  ),
  sheet: (w) => (
    <g className="mm-s" strokeWidth={w}>
      <rect x="2.75" y="1.5" width="10.5" height="13" rx="1.9" />
      <path d="M5.75 5H10.25M5.75 11H9" opacity=".55" />
      <path className="mm-sg-s" d="M.9 8H15.1" />
    </g>
  ),
  pen: (w) => (
    <g className="mm-s" strokeWidth={w}>
      <path className="mm-sg-q" pathLength="1" d="M2.4 14.25H8.6" />
      <g className="mm-sg-p">
        <path d="M-.15 0 .55-2.75 4.35-9.35a1.25 1.25 0 0 1 2.15 1.25L2.7-1.5Z" transform="translate(8.6 13.3)" />
      </g>
    </g>
  ),
};

export interface StateGlyphProps {
  kind: StateGlyphKind;
  size: number;
  moving?: boolean;
  className?: string;
}
export function StateGlyph({ kind, size, moving, className }: StateGlyphProps): ReactNode {
  const ref = useRef<SVGSVGElement>(null);
  useRuns(ref);
  return (
    <svg ref={ref} width={size} height={size} viewBox="0 0 16 16" className={cn('m mm-draw', moving && 'mm-go', (kind === 'list' || kind === 'pen') && 'mm-mirror', className)} aria-hidden focusable="false">
      {SHAPES[kind](size >= 56 ? 1.1 : 1.5)}
    </svg>
  );
}

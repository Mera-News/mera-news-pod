'use client';

import { useRef, type ReactNode } from 'react';
import { useRuns } from '@/components/motion/use-runs';
import { cn } from '@/lib/utils';

export type StepGlyphKind = 'think' | 'facts' | 'web' | 'place' | 'ask' | 'skill' | 'remove' | 'link';

const dots = [6.8, 10, 13.2];
const s = { className: 'mm-s', strokeWidth: 1.5 };

/** A chat step's picture on a 20 unit grid; only its crimson part moves. */
const SHAPES: Record<StepGlyphKind, ReactNode> = {
  think: (
    <>
      <path {...s} d="M4 4.5H16a2 2 0 0 1 2 2V12a2 2 0 0 1-2 2H9.5L6 17V14H4a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2Z" />
      <g className="mm-f" opacity=".45">
        {dots.map((x) => (
          <circle key={x} cx={x} cy="9.2" r="1.1" />
        ))}
      </g>
      <g className="mm-pt mm-st-d">
        {dots.map((x) => (
          <circle key={x} cx={x} cy="9.2" r="1.2" opacity="0" />
        ))}
      </g>
    </>
  ),
  web: (
    <>
      <g {...s}>
        <circle cx="9" cy="9" r="6.5" />
        <path d="M2.5 9H15.5" />
        <ellipse cx="9" cy="9" rx="2.8" ry="6.5" />
      </g>
      <g className="mm-st-w mm-s mm-red">
        <circle className="mm-ground" cx="14.5" cy="14.5" r="2.8" />
        <path d="M16.6 16.6L18.5 18.5" />
      </g>
    </>
  ),
  facts: (
    <>
      <g {...s}>
        <path d="M4.5 10.5H4a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 4 3.5h7A1.5 1.5 0 0 1 12.5 5V7" />
        <rect x="4.5" y="7" width="10" height="7" rx="1.5" />
      </g>
      <g className="mm-st-f mm-s mm-red">
        <circle className="mm-ground" cx="14" cy="13" r="3" />
        <path d="M16.2 15.2L18.3 17.3" />
      </g>
    </>
  ),
  place: (
    <>
      <ellipse className="mm-center mm-st-o mm-s" cx="10" cy="17.3" rx="3" ry=".9" strokeWidth="1.2" />
      <g className="mm-st-p">
        <path {...s} d="M10 16C13.3 12.4 15 10 15 7.7a5 5 0 0 0-10 0C5 10 6.7 12.4 10 16Z" />
        <circle className="mm-pt" cx="10" cy="7.8" r="1.8" />
      </g>
    </>
  ),
  ask: (
    <>
      <circle {...s} cx="10" cy="10" r="7.5" />
      <g className="mm-st-q">
        <path className="mm-s mm-red" d="M7.8 8a2.3 2.3 0 1 1 3.4 2.1c-.8.4-1.2.8-1.2 1.6" />
        <circle className="mm-pt" cx="10" cy="14.4" r="1" />
      </g>
    </>
  ),
  skill: (
    <>
      <g {...s}>
        <path d="M10 5.5C8 4.4 5.6 4.2 3 4.5V15c2.6-.3 5 0 7 1 2-1 4.4-1.3 7-1V4.5c-2.6-.3-5-.1-7 1Z" />
        <path d="M10 5.5V16" />
      </g>
      <path className="mm-st-b mm-s mm-red" d="M10 5.5C11.6 4.7 13.4 4.4 15.5 4.6V14" />
    </>
  ),
  remove: (
    <g className="mm-st-r">
      <rect {...s} x="3" y="4.5" width="11" height="11" rx="2" />
      <path className="mm-s mm-red" d="M6 10H11" />
    </g>
  ),
  link: (
    <>
      <g {...s}>
        <g className="mm-st-l1">
          <path d="M2 10H5.2M5.2 6.6V13.4H7a3.4 3.4 0 0 0 0-6.8Z" transform="translate(-.4)" />
        </g>
        <g className="mm-st-l2">
          <path d="M18 10H14.8M14.8 6.6V13.4H13a3.4 3.4 0 0 1 0-6.8Z" transform="translate(.4)" />
        </g>
      </g>
      <circle className="mm-pt mm-st-l3" cx="10" cy="10" r="1.3" />
    </>
  ),
};

export interface StepGlyphProps {
  kind: StepGlyphKind;
  moving?: boolean;
  className?: string;
}
export function StepGlyph({ kind, moving, className }: StepGlyphProps): ReactNode {
  const ref = useRef<SVGSVGElement>(null);
  useRuns(ref);
  return (
    <svg ref={ref} width="20" height="20" viewBox="0 0 20 20" className={cn('m mm-draw', moving && 'mm-go', className)} aria-hidden focusable="false">
      {SHAPES[kind]}
    </svg>
  );
}

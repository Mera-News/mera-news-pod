'use client';

import { useRef, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useRuns } from './use-runs';

export interface SetupDoneProps {
  title: string;
  className?: string;
}
/** Everything the reader gave Mera comes together as the logo. */
export function SetupDone({ title, className }: SetupDoneProps): ReactNode {
  return (
    <div className={cn('m mm-sd grid justify-items-center gap-3.5 text-center', className)}>
      <svg width="132" height="132" viewBox="146 146 732 732" className="mm-draw" aria-hidden focusable="false">
        <g clipPath="url(#mm-in)">
          <g className="mm-sd-c mm-s" strokeWidth="10" opacity=".28">
            {/* They arrive from the bottom row up. */}
            {[330, 465, 600].map((y, row) =>
              [320, 490, 660].map((x, col) => <rect key={`${x}-${y}`} x={x} y={y} width="150" height="110" rx="14" style={{ '--i': (2 - row) * 3 + col } as CSSProperties} />),
            )}
          </g>
          <use href="#mm-cone" className="mm-beam" />
        </g>
        <rect className="mm-center mm-sd-h mm-s" x="490" y="465" width="150" height="110" rx="14" strokeWidth="16" />
        <circle className="mm-center mm-sd-p mm-pt" cx="512" cy="748" r="20" />
        <path className="mm-sd-f mm-s" pathLength="1" strokeWidth="24" d="M512 854 L279 720 V304 L512 170 L745 304 V720 Z" />
      </svg>
      <h2 className="text-page">{title}</h2>
    </div>
  );
}

/** `on` false keeps the children where they are and only puts the light out, so a field inside keeps its text. */
export interface SetupLightProps {
  tone: 'ask' | 'next';
  /** Default true. */
  on?: boolean;
  children: ReactNode;
  className?: string;
}
export function SetupLight({ tone, on = true, children, className }: SetupLightProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  useRuns(ref);
  return (
    <div ref={ref} className={cn(on && `m mm-glow mm-glow-${tone}`, className)}>
      {children}
    </div>
  );
}

export interface SetupRayProps {
  on: boolean;
  children: ReactNode;
  className?: string;
}
/** Six laps of light round a pill button, then a still lit edge. */
export function SetupRay({ on, children, className }: SetupRayProps): ReactNode {
  return (
    <div className={cn('m relative w-fit max-w-full', className)}>
      {children}
      {on && (
        <svg className="mm-ray" aria-hidden focusable="false">
          <rect className="mm-s mm-ray-t" width="100%" height="100%" rx="27" strokeWidth="2" />
          <rect className="mm-s mm-ray-r" pathLength="100" width="100%" height="100%" rx="27" strokeWidth="4" />
        </svg>
      )}
    </div>
  );
}

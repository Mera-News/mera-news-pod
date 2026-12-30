'use client';

import { useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useRuns } from './use-runs';

const vars = (v: Record<string, string | number>) => v as CSSProperties;
const ROWS = [
  { y: 28, width: 56 },
  { y: 41, width: 42 },
  { y: 54, width: 52 },
  { y: 67, width: 36 },
];

export interface SourcePictureProps {
  kind: 'mera' | 'own';
  moving: boolean;
  className?: string;
}
/** The two answers to "Where should your news come from?": news always flowing in, or a server that comes on, fetches and goes off. */
export function SourcePicture({ kind, moving, className }: SourcePictureProps): ReactNode {
  const ref = useRef<SVGSVGElement>(null);
  useRuns(ref);
  const id = `mm${useId().replace(/\W/g, '')}`;
  return (
    <svg ref={ref} width="212" height="117" viewBox="0 0 210 116" className={cn('m mm-draw h-auto max-w-full', moving && 'mm-go', className)} aria-hidden focusable="false">
      {kind === 'mera' ? (
        <>
          <svg x="-8" y="22" width="72" height="72" viewBox="146 146 732 732">
            <g className={moving ? 'mm-work' : undefined} clipPath="url(#mm-in)">
              <g opacity=".3">
                <g className="mm-run">
                  <use href="#mm-cards" />
                  <use href="#mm-cards" x="510" />
                </g>
              </g>
              <g className="mm-light" style={{ transformOrigin: '512px 760px' }}>
                <use href="#mm-cone" fill="currentColor" opacity=".3" />
              </g>
            </g>
            <circle className="mm-pt" cx="512" cy="748" r="26" />
            <use href="#mm-hex" className="mm-s" strokeWidth="30" />
          </svg>
          {/* The cards go behind the screen. */}
          <clipPath id={id}>
            <rect x="0" y="0" width="129" height="116" />
          </clipPath>
          <g clipPath={`url(#${id})`}>
            <g className="mm-s" strokeWidth="1.5" style={{ color: 'var(--ink-2)' }}>
              <rect className="mm-sp-c" style={vars({ '--r': '18px' })} x="50" y="51" width="18" height="13" rx="2.5" />
              <rect className="mm-sp-c mm-sp-2" style={vars({ '--r': '47px' })} x="50" y="51" width="18" height="13" rx="2.5" />
              <rect className="mm-sp-c mm-sp-3" style={vars({ '--r': '0px' })} x="50" y="51" width="18" height="13" rx="2.5" />
            </g>
          </g>
          <g className="mm-s" strokeWidth="2.4">
            <rect x="130" y="20" width="76" height="66" rx="7" />
            <path d="M156 98H180" />
          </g>
          <g className="mm-f" opacity=".75">
            {[54, 42, 50, 36].map((width, i) => (
              <rect key={i} x="140" y={32 + i * 11} width={width} height="5" rx="2.5" />
            ))}
          </g>
        </>
      ) : (
        <>
          <g className="mm-s" strokeWidth="2.4">
            <rect x="27" y="6" width="156" height="90" rx="9" />
            <path d="M86 109H124" />
          </g>
          <svg x="38" y="20" width="62" height="62" viewBox="146 146 732 732">
            <g clipPath="url(#mm-in)">
              <use href="#mm-cards" className="mm-ghost" />
            </g>
            <g className="mm-sp-on">
              <use href="#mm-cone" className="mm-beam" />
            </g>
            <circle className="mm-pt0" cx="512" cy="748" r="18" style={{ strokeWidth: 14 }} />
            <circle className="mm-pt mm-sp-on" cx="512" cy="748" r="28" />
            <use href="#mm-hex" className="mm-s" strokeWidth="32" />
          </svg>
          <g className="mm-f" opacity=".16">
            {ROWS.map((r) => (
              <rect key={r.y} x="112" y={r.y} width={r.width} height="5" rx="2.5" />
            ))}
          </g>
          <g className="mm-f" opacity=".8">
            {ROWS.map((r, i) => (
              <rect key={r.y} className="mm-sp-l" style={vars({ '--i': i })} x="112" y={r.y} width={r.width} height="5" rx="2.5" />
            ))}
          </g>
        </>
      )}
    </svg>
  );
}

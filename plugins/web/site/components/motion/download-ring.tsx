import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** The frame from its foot, clockwise: what fills with the real bytes. */
const FRAME = 'M512 854 L279 720 V304 L512 170 L745 304 V720 Z';

export interface DownloadRingProps {
  /** 0 to 1. */
  value: number;
  failed?: boolean;
  size?: number;
  className?: string;
}
export function DownloadRing({ value, failed, size = 96, className }: DownloadRingProps): ReactNode {
  // Stopped part way, the frame keeps a gap even if every byte had arrived.
  const shown = Math.max(0, Math.min(failed ? 0.74 : 1, value || 0));
  return (
    <svg width={size} height={size} viewBox="146 146 732 732" className={cn('m mm-draw', className)} aria-hidden focusable="false">
      <use href="#mm-hex" className="mm-s" strokeWidth="24" opacity=".2" />
      {!failed && (
        <g clipPath="url(#mm-in)">
          <g className="mm-s mm-ghost" strokeWidth="10">
            {/* The rows of news fill from the bottom, one for each third. */}
            {[330, 465, 600].map((y, i) => (
              <g key={y} className="mm-ring-row" style={{ opacity: shown >= (3 - i) * 0.29 ? 1 : 0 }}>
                {[320, 490, 660].map((x) => (
                  <rect key={x} x={x} y={y} width="150" height="110" rx="14" />
                ))}
              </g>
            ))}
          </g>
        </g>
      )}
      {shown > 0 && <path className="mm-ring-p mm-s" pathLength="100" strokeWidth="24" d={FRAME} style={{ strokeDashoffset: 100 * (1 - shown) }} />}
      {failed && <circle className="mm-ring-w" cx="512" cy="512" r="26" />}
    </svg>
  );
}

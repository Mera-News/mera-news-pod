import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface ScoreArcProps {
  score: number;
  /** A CSS colour. */
  ink: string;
  className?: string;
}
export function ScoreArc({ score, ink, className }: ScoreArcProps): ReactNode {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" className={cn('m mm-draw', className)} aria-hidden focusable="false">
      <circle className="mm-s" cx="7" cy="7" r="6" strokeWidth="2" style={{ color: 'var(--line)' }} />
      {score > 0 && <circle className="mm-s mm-sa mm-sc" pathLength="100" cx="7" cy="7" r="6" strokeWidth="2" style={{ color: ink, '--v': Math.min(100, score) } as CSSProperties} />}
    </svg>
  );
}

export interface LockMarkProps {
  size: number;
  play?: boolean;
  className?: string;
}
export function LockMark({ size, play, className }: LockMarkProps): ReactNode {
  return (
    <svg width={size} height={size} viewBox="146 146 732 732" className={cn('m mm-draw', play && 'mm-play', className)} aria-hidden focusable="false">
      <g clipPath="url(#mm-in)">
        <use href="#mm-cards" className="mm-ghost" />
        <use href="#mm-cone" className="mm-beam" />
      </g>
      <rect className="mm-s" x="490" y="465" width="150" height="110" rx="14" strokeWidth="16" />
      <use href="#mm-hex" className="mm-s" strokeWidth="24" />
      <circle className="mm-ground" cx="716" cy="742" r="124" />
      <g transform="translate(608 622) scale(9)">
        <g className="mm-lk">
          <path className="mm-s" strokeWidth="2.2" d="M7.6 10.5V7.4a4.4 4.4 0 0 1 8.8 0v3.1" />
        </g>
        <rect className="mm-f" x="4.6" y="10.4" width="14.8" height="11" rx="2.4" />
      </g>
    </svg>
  );
}

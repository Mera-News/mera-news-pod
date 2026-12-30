'use client';

import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

function Mark({ className, children }: { className: string; children: ReactNode }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" className={cn('m mm-draw', className)} aria-hidden focusable="false">
      {children}
    </svg>
  );
}

const RIBBON = 'M6.5 3.5h11a1 1 0 0 1 1 1V20.5L12 16.4 5.5 20.5V4.5a1 1 0 0 1 1-1Z';

export interface SaveMarkProps {
  saved: boolean;
  play?: boolean;
  className?: string;
}
export function SaveMark({ saved, play, className }: SaveMarkProps): ReactNode {
  const id = `mm${useId().replace(/\W/g, '')}`;
  return (
    <Mark className={cn(saved && 'mm-saved', play && 'mm-play', className)}>
      <clipPath id={id}>
        <path d={RIBBON} />
      </clipPath>
      <g key={String(saved)} className="mm-sv-all">
        <path className="mm-s" strokeWidth="1.8" d={RIBBON} />
        <g clipPath={`url(#${id})`}>
          <rect className="mm-sv-f mm-f" x="5" y="3" width="14" height="18" />
        </g>
      </g>
    </Mark>
  );
}

export interface FollowMarkProps {
  following: boolean;
  play?: boolean;
  className?: string;
}
export function FollowMark({ following, play, className }: FollowMarkProps): ReactNode {
  return (
    <Mark className={cn('mm-mirror', play && 'mm-play', className)}>
      {/* The sample's 20 unit grid on the 24 unit one. */}
      <g transform="scale(1.2)">
        {following ? (
          <>
            <g className="mm-s" strokeWidth="1.5">
              <path className="mm-fm-v" d="M10 4V16" />
              <path className="mm-fm-h" d="M8 10H16" />
              <path className="mm-fm-a" pathLength="1" d="M8 4.4H14" />
              <path className="mm-fm-c" pathLength="1" d="M8 15.6H13" />
            </g>
            <circle className="mm-center mm-fm-d mm-pt" cx="4" cy="4.4" r="2.3" />
          </>
        ) : (
          <path className="mm-s" strokeWidth="1.5" d="M10 4V16M4 10H16" />
        )}
      </g>
    </Mark>
  );
}

export interface FeedbackMarkProps {
  taken: boolean;
  play?: boolean;
  className?: string;
}
export function FeedbackMark({ taken, play, className }: FeedbackMarkProps): ReactNode {
  return (
    <Mark className={cn(play && 'mm-play', className)}>
      <g className="mm-s" strokeWidth="1.8">
        <path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H8.4L4.7 20.4A1 1 0 0 1 3 19.7V6a2 2 0 0 1 2-2Z" />
        {taken ? (
          <>
            <g className="mm-fb-x">
              <path d="M12 7.4v3.4M12 13.6v.01" />
            </g>
            <path className="mm-tick mm-fb-k" pathLength="1" d="M8.6 10.6l2.4 2.4 4.6-4.8" />
          </>
        ) : (
          <path d="M12 7.4v3.4M12 13.6v.01" />
        )}
      </g>
    </Mark>
  );
}

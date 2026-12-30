import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type TabIconName = 'feed' | 'stories' | 'world' | 'library' | 'you';

/** The five tabs' icons (lucide's shapes), each with its own small movement. */
const SHAPES: Record<TabIconName, ReactNode> = {
  feed: (
    <>
      <path d="M7 4.5h12.5a1.5 1.5 0 0 1 1.5 1.5v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9.5h4M7 4.5V18a2 2 0 0 1-2 2" />
      <g className="mm-ti-n">
        <path d="M10.5 8.5h7" />
        <path d="M10.5 12h7" />
        <path d="M10.5 15.5h4.5" />
      </g>
    </>
  ),
  stories: (
    <g className="mm-ti-s">
      {[6, 12, 18].map((y) => (
        <g key={y}>
          <path d={`M4 ${y}h.01`} strokeWidth="2.6" />
          <path d={`M8.5 ${y}H20.5`} />
        </g>
      ))}
    </g>
  ),
  world: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12H21" />
      <ellipse className="mm-ti-w" cx="12" cy="12" rx="4" ry="9" />
    </>
  ),
  library: <path className="mm-ti-b" d="M7 3.5h10a1 1 0 0 1 1 1V20.5L12 16.6 6 20.5V4.5a1 1 0 0 1 1-1Z" />,
  you: (
    <g className="mm-ti-g">
      <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
      <circle cx="12" cy="12" r="3" />
    </g>
  ),
};

export interface TabIconProps {
  tab: TabIconName;
  play?: boolean;
  className?: string;
}
export function TabIcon({ tab, play, className }: TabIconProps): ReactNode {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" className={cn('m mm-draw', play && 'mm-play', className)} aria-hidden focusable="false">
      <g className="mm-s" strokeWidth="1.8">
        {SHAPES[tab]}
      </g>
    </svg>
  );
}

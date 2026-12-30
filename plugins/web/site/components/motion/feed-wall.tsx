import type { ReactNode } from 'react';
import type { FeedState } from '@/components/glyphs/feed-dot';

export interface FeedWallProps {
  feeds: { id: string; state: FeedState }[];
  className?: string;
}
export function FeedWall(_: FeedWallProps): ReactNode {
  return null;
}

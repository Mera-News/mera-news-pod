import type { ReactNode } from 'react';

export type FeedState = 'fetched' | 'fetching' | 'waiting' | 'failed';

export interface FeedDotProps {
  state: FeedState;
  className?: string;
}
export function FeedDot(_: FeedDotProps): ReactNode {
  return null;
}

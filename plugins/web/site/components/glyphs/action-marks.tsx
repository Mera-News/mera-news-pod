import type { ReactNode } from 'react';

export interface SaveMarkProps {
  saved: boolean;
  play?: boolean;
  className?: string;
}
export function SaveMark(_: SaveMarkProps): ReactNode {
  return null;
}

export interface FollowMarkProps {
  following: boolean;
  play?: boolean;
  className?: string;
}
export function FollowMark(_: FollowMarkProps): ReactNode {
  return null;
}

export interface FeedbackMarkProps {
  taken: boolean;
  play?: boolean;
  className?: string;
}
export function FeedbackMark(_: FeedbackMarkProps): ReactNode {
  return null;
}

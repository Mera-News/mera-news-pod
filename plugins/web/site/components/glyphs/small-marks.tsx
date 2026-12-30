import type { ReactNode } from 'react';

export interface ScoreArcProps {
  score: number;
  /** A CSS colour. */
  ink: string;
  className?: string;
}
export function ScoreArc(_: ScoreArcProps): ReactNode {
  return null;
}

export interface LockMarkProps {
  size: number;
  play?: boolean;
  className?: string;
}
export function LockMark(_: LockMarkProps): ReactNode {
  return null;
}

import type { ReactNode } from 'react';

export interface CardSkeletonProps {
  className?: string;
}
export function CardSkeleton(_: CardSkeletonProps): ReactNode {
  return null;
}

export interface RowSkeletonProps {
  count: number;
  className?: string;
}
export function RowSkeleton(_: RowSkeletonProps): ReactNode {
  return null;
}

export interface LineSkeletonProps {
  className?: string;
}
export function LineSkeleton(_: LineSkeletonProps): ReactNode {
  return null;
}

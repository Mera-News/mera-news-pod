import type { ReactNode } from 'react';

export interface HexRingProps {
  size: 16 | 24 | 40;
  label: string;
  className?: string;
}
export function HexRing(_: HexRingProps): ReactNode {
  return null;
}

/** A HexRing that shows after 300 ms. */
export interface SpinnerProps {
  label: string;
  className?: string;
}
export function Spinner(_: SpinnerProps): ReactNode {
  return null;
}

import type { ReactNode } from 'react';

export interface NewPillProps {
  count: number;
  onClick: () => void;
  className?: string;
}
export function NewPill(_: NewPillProps): ReactNode {
  return null;
}

export interface RollCountProps {
  value: string;
  className?: string;
}
export function RollCount(_: RollCountProps): ReactNode {
  return null;
}

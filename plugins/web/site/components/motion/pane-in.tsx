import type { ReactNode } from 'react';

export interface PaneInProps {
  open: boolean;
  children: ReactNode;
  className?: string;
}
export function PaneIn({ children }: PaneInProps): ReactNode {
  return children;
}

export interface LandProps {
  children: ReactNode;
  className?: string;
}
export function Land({ children }: LandProps): ReactNode {
  return children;
}

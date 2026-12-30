import type { ReactNode } from 'react';

export interface NewsRunProps {
  landed: boolean;
  rows?: number;
  children: ReactNode;
  className?: string;
}
export function NewsRun({ children }: NewsRunProps): ReactNode {
  return children;
}

import type { ReactNode } from 'react';

export interface FactSavedProps {
  state: 'saved' | 'finding' | 'found';
  topics: string[];
  play?: boolean;
  children: ReactNode;
  className?: string;
}
export function FactSaved({ children }: FactSavedProps): ReactNode {
  return children;
}

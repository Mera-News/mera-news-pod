import type { ReactNode } from 'react';

export interface BlankSentenceProps {
  /** With {blank} where the field goes. */
  sentence: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  onDone: () => void;
  canDone: boolean;
  max: number;
  children?: ReactNode;
  className?: string;
}
export function BlankSentence(_: BlankSentenceProps): ReactNode {
  return null;
}

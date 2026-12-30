import type { ReactNode } from 'react';
import type { CostView } from '@/lib/news-cost';

/** The pill "Every 30 minutes", each choice with its cost. */
export interface IntervalMenuProps {
  value: number | null;
  publications: number;
  server: CostView;
  /** Also "Only when you ask", last. */
  withAsk?: boolean;
  /** Said on top of the menu. */
  note?: string;
  disabled?: boolean;
  onChange: (everyMinutes: number | null) => void;
}
export function IntervalMenu(_: IntervalMenuProps): ReactNode {
  return null;
}

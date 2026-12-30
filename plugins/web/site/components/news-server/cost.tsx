import type { ReactNode } from 'react';
import type { CostView } from '@/lib/news-cost';

/** "What it costs", yours beside all of the list, with the actions that make it lighter. */
export interface CostPanelProps {
  publications: number;
  /** How many the whole list has. */
  all: number;
  everyMinutes: number | null;
  server: CostView;
  /** The country "Only 20 from ..." names, and what it does. Left out: the action is not offered. */
  only20?: { country: string; run: () => void };
  onMera?: () => void;
}
export function CostPanel(_: CostPanelProps): ReactNode {
  return null;
}

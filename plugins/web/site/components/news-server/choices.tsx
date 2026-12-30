import type { ReactNode } from 'react';
import type { PublicationList } from '@/lib/api';
import type { Selection } from '@/lib/publications';

/** "20 from each country you choose", "Choose them myself" with its chooser, and "All". */
export interface PublicationChoicesProps {
  list: PublicationList;
  value: Selection;
  onChange: (next: Selection) => void;
  /** The reader's countries, alpha-3. */
  mine: readonly string[];
  everyMinutes: number | null;
}
export function PublicationChoices(_: PublicationChoicesProps): ReactNode {
  return null;
}

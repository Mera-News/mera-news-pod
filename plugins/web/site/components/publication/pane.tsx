import type { ReactNode } from 'react';

/** The publication the address names (`publication`, or `name` and `country`, and `pub`). */
export interface PublicationPaneProps {
  /** Set when the pane was reached from inside the reader. */
  onBack?: () => void;
}
export function PublicationPane(_: PublicationPaneProps): ReactNode {
  return null;
}

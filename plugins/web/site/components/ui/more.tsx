import type { ReactNode } from 'react';

/** At the end of a list inside a pane: asks for more when it comes near, "Retry" when that failed. */
export interface MoreProps {
  loading: boolean;
  failed: boolean;
  onMore: () => void;
  className?: string;
}
export function More(_: MoreProps): ReactNode {
  return null;
}

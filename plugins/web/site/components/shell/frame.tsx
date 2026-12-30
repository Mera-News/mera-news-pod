import type { ReactNode } from 'react';

/** Rail, page, docked chat, the Mera button, sheets and toasts. */
export interface FrameProps {
  children: ReactNode;
}
export function Frame({ children }: FrameProps): ReactNode {
  return children;
}

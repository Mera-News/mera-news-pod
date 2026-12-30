import type { ReactNode } from 'react';

export type EmptySceneKind = 'quiet' | 'profile' | 'stories' | 'saved' | 'archive' | 'checks' | 'activity' | 'inbox' | 'search' | 'publication' | 'gone' | 'failed';

export interface EmptySceneProps {
  kind: EmptySceneKind;
  size?: 156 | 96;
  done?: boolean;
  className?: string;
}
export function EmptyScene(_: EmptySceneProps): ReactNode {
  return null;
}

export interface PaneHintProps {
  children: ReactNode;
  className?: string;
}
export function PaneHint({ children }: PaneHintProps): ReactNode {
  return children;
}

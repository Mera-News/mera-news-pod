'use client';

import type { ReactNode, RefObject } from 'react';

export interface Level {
  id: string;
  /** The pane's name for a screen reader. */
  label: string;
  node: ReactNode;
  /** Nothing can stand here: it is not drawn, and the level before takes its room. */
  empty?: boolean;
  /** Goes to the parent's address: the back arrow of the first visible pane. */
  parent?: () => void;
}

export interface PanesProps {
  levels: Level[];
  /** The deepest level the address names, from 0. */
  depth: number;
  template?: 'default' | 'feed' | 'library' | 'settings';
}
export function Panes(_: PanesProps): ReactNode {
  return null;
}

export interface PaneHeaderProps {
  title?: string;
  /** The full text first, then one line once it has scrolled away. */
  long?: boolean;
  start?: ReactNode;
  end?: ReactNode;
  onBack?: () => void;
}
export function PaneHeader(_: PaneHeaderProps): ReactNode {
  return null;
}

/** Where the caller stands: its level, whether it is the last pane drawn, and the pane's scroller. */
export const usePane = (): { index: number; last: boolean; scroller: RefObject<HTMLElement | null> } => NOWHERE;
const NOWHERE = { index: 0, last: true, scroller: { current: null } };

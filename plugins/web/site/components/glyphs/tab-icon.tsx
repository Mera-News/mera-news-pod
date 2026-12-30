import type { ReactNode } from 'react';

export type TabIconName = 'feed' | 'stories' | 'world' | 'library' | 'you';

export interface TabIconProps {
  tab: TabIconName;
  play?: boolean;
  className?: string;
}
export function TabIcon(_: TabIconProps): ReactNode {
  return null;
}

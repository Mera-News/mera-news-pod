import type { ReactNode } from 'react';

export interface MeraMarkProps {
  size: number;
  state?: 'still' | 'here' | 'work';
  className?: string;
}
export function MeraMark(_: MeraMarkProps): ReactNode {
  return null;
}

export interface LightSwitchProps {
  size?: number;
  on: boolean;
  play?: boolean;
  className?: string;
}
export function LightSwitch(_: LightSwitchProps): ReactNode {
  return null;
}

export interface OfflineMarkProps {
  size?: number;
  className?: string;
}
export function OfflineMark(_: OfflineMarkProps): ReactNode {
  return null;
}

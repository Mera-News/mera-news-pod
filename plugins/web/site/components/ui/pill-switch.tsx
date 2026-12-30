import type { ReactNode } from 'react';
import type { IconName } from './icon';

export interface PillSwitchProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: IconName; count?: number; dot?: boolean }[];
  onChange: (value: T) => void;
  /** Full width. */
  fill?: boolean;
  className?: string;
}
export function PillSwitch<T extends string>(_: PillSwitchProps<T>): ReactNode {
  return null;
}

import type { ReactNode } from 'react';
import type { IconName } from './icon';

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: IconName;
  danger?: boolean;
}
export interface ChipMenuProps<T extends string> {
  label: string;
  value: T;
  options: ChipOption<T>[];
  onChange: (value: T) => void;
  icon?: IconName;
  className?: string;
}
export function ChipMenu<T extends string>(_: ChipMenuProps<T>): ReactNode {
  return null;
}

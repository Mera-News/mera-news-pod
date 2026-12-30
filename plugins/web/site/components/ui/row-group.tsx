import type { ReactNode } from 'react';
import type { ChipOption } from './chip-menu';
import type { IconName } from './icon';

export interface RowGroupProps {
  title?: string;
  children: ReactNode;
  className?: string;
}
export function RowGroup(_: RowGroupProps): ReactNode {
  return null;
}

export interface RowProps {
  icon?: IconName;
  title: string;
  caption?: ReactNode;
  value?: ReactNode;
  href?: string;
  onClick?: () => void;
  current?: boolean;
  dot?: boolean;
  end?: ReactNode;
  danger?: boolean;
  className?: string;
}
export function Row(_: RowProps): ReactNode {
  return null;
}

export interface SwitchRowProps {
  title: string;
  caption?: ReactNode;
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  className?: string;
}
export function SwitchRow(_: SwitchRowProps): ReactNode {
  return null;
}

export interface MenuRowProps<T extends string> {
  icon?: IconName;
  title: string;
  caption?: ReactNode;
  value: T;
  options: ChipOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}
export function MenuRow<T extends string>(_: MenuRowProps<T>): ReactNode {
  return null;
}

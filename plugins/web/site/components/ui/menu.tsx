import type { ReactElement, ReactNode } from 'react';
import type { IconName } from './icon';

export interface MenuProps {
  label: string;
  /** Its own button. Without one the menu is open while `at` is set. */
  trigger?: ReactElement;
  /** An element to open beside, or a point (a context click). */
  at?: HTMLElement | { x: number; y: number } | null;
  /** Closed by a choice, Escape or a click outside. */
  onClose?: () => void;
  children: ReactNode;
  className?: string;
}
export function Menu(_: MenuProps): ReactNode {
  return null;
}

export interface MenuItemProps {
  icon?: IconName;
  label: string;
  hint?: string;
  danger?: boolean;
  checked?: boolean;
  /** Opens another level: a chevron, and the menu stays open. */
  opens?: boolean;
  onClick: () => void;
  className?: string;
}
export function MenuItem(_: MenuItemProps): ReactNode {
  return null;
}

export interface MenuLevelProps {
  title?: string;
  note?: string;
  onBack: () => void;
  children: ReactNode;
  className?: string;
}
export function MenuLevel(_: MenuLevelProps): ReactNode {
  return null;
}

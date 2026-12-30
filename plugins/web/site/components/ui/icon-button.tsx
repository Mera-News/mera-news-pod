import type { MouseEvent, ReactNode } from 'react';
import type { IconName } from './icon';

export interface IconButtonProps {
  icon: IconName;
  /** Also its tooltip. */
  label: string;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  filled?: boolean;
  size?: 16 | 20 | 24;
  pressed?: boolean;
  disabled?: boolean;
  className?: string;
}
export function IconButton(_: IconButtonProps): ReactNode {
  return null;
}
